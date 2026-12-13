import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import call, patch

import openai

if int(openai.__version__.split(".")[0]) >= 3:
    import httpx2 as httpx
else:
    import httpx

os.environ.setdefault("OPENAI_API_KEY", "test-key")

from docs_assistant import translate


class TranslationRateLimitTests(unittest.TestCase):
    def translate_with_limit(self, headers, *, failures, retries=3):
        self.requests = 0

        def respond(request):
            self.requests += 1
            if self.requests <= failures:
                return httpx.Response(429, headers=headers, text="Rate limit exceeded")
            return httpx.Response(
                200, json={"choices": [{"message": {"content": "# Guide"}}]}
            )

        with (
            httpx.Client(transport=httpx.MockTransport(respond)) as transport,
            patch.object(
                translate, "client", translate.client.with_options(http_client=transport)
            ),
            patch.object(translate, "MAX_RETRIES", retries),
            patch.object(translate.time, "sleep") as sleep,
        ):
            self.sleep = sleep
            return translate.translate_content("# 指南", "en")

    def test_persistent_limit_uses_one_retry_budget_and_still_fails(self):
        with self.assertRaises(openai.RateLimitError):
            self.translate_with_limit({}, failures=12)
        self.assertEqual(self.requests, 4)
        self.assertEqual(self.sleep.call_args_list, [call(15), call(30), call(60)])

    def test_rate_limit_honors_retry_after_and_recovers(self):
        result = self.translate_with_limit({"Retry-After": "75"}, failures=1)
        self.assertEqual(result, "# Guide")
        self.assertEqual(self.requests, 2)
        self.sleep.assert_called_once_with(75)

    def test_rate_limit_accepts_milliseconds_dates_and_invalid_hints(self):
        for headers, expected in (
            ({"Retry-After-Ms": "2500"}, 2.5),
            ({"Retry-After": "Thu, 01 Jan 1970 00:01:00 GMT"}, 60),
            ({"Retry-After": "bogus"}, 15),
        ):
            with self.subTest(headers=headers), patch.object(translate.time, "time", return_value=0):
                self.translate_with_limit(headers, failures=1)
                self.sleep.assert_called_once_with(expected)


class TranslateFailureReportingTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.docs_dir = Path(self.temp_dir.name)
        self.source_file = self.docs_dir / "guide.md"
        self.source_file.write_text("# 指南\n", encoding="utf-8")

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_partial_language_failure_marks_file_as_failed(self):
        def translate_content(content, language, **kwargs):
            if language == "en":
                raise RuntimeError("translation unavailable")
            return "# ガイド\n"

        with (
            patch.object(translate, "DOCS_DIR", self.docs_dir),
            patch.object(translate, "get_source_diff", return_value=""),
            patch.object(translate, "collect_image_url_mapping", return_value={}),
            patch.object(
                translate,
                "get_repo_relative_posix_path",
                side_effect=lambda path: (
                    f"docs/docs/{path.relative_to(self.docs_dir).as_posix()}"
                ),
            ),
            patch.object(translate, "translate_content", side_effect=translate_content),
        ):
            succeeded = translate.translate_file(self.source_file)

        self.assertFalse(succeeded)
        self.assertFalse((self.docs_dir / "en" / "guide.md").exists())
        self.assertTrue((self.docs_dir / "ja" / "guide.md").exists())

    def test_skipped_language_does_not_hide_other_language_failure(self):
        existing_translation = self.docs_dir / "en" / "guide.md"
        existing_translation.parent.mkdir()
        existing_translation.write_text("# Guide\n", encoding="utf-8")

        with (
            patch.object(translate, "DOCS_DIR", self.docs_dir),
            patch.object(translate, "FORCE_TRANSLATE", False),
            patch.object(translate, "get_source_diff", return_value=""),
            patch.object(translate, "collect_image_url_mapping", return_value={}),
            patch.object(
                translate,
                "get_repo_relative_posix_path",
                side_effect=lambda path: (
                    f"docs/docs/{path.relative_to(self.docs_dir).as_posix()}"
                ),
            ),
            patch.object(
                translate,
                "translate_content",
                side_effect=RuntimeError("translation unavailable"),
            ),
        ):
            succeeded = translate.translate_file(self.source_file)

        self.assertFalse(succeeded)
        self.assertEqual(
            existing_translation.read_text(encoding="utf-8"),
            "# Guide\n",
        )
        self.assertFalse((self.docs_dir / "ja" / "guide.md").exists())

    def test_blank_api_response_is_rejected(self):
        response = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content="   "))]
        )

        with (
            patch.object(
                translate.client.chat.completions,
                "create",
                return_value=response,
            ),
            patch.object(translate, "MAX_RETRIES", 0),
        ):
            with self.assertRaisesRegex(ValueError, "为空"):
                translate.translate_content("# 指南\n", "en")

    def test_outer_code_fence_with_blank_content_is_rejected(self):
        response = SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content="```markdown\n   \n```")
                )
            ]
        )

        with (
            patch.object(
                translate.client.chat.completions,
                "create",
                return_value=response,
            ),
            patch.object(translate, "MAX_RETRIES", 0),
        ):
            with self.assertRaisesRegex(ValueError, "为空"):
                translate.translate_content("# 指南\n", "en")

    def test_main_exits_nonzero_when_any_file_fails(self):
        with (
            patch.object(translate, "DOCS_DIR", self.docs_dir),
            patch.object(translate, "MAX_WORKERS", 1),
            patch.object(translate, "detect_manual_translations", return_value=set()),
            patch.object(translate, "translate_file", return_value=False),
            patch.object(sys, "argv", ["translate.py", str(self.source_file)]),
        ):
            with self.assertRaises(SystemExit) as raised:
                translate.main()

        self.assertEqual(raised.exception.code, 1)

    def test_manual_translation_detection_rejects_invalid_diff(self):
        failed_diff = subprocess.CompletedProcess(
            args=["git", "diff"],
            returncode=128,
            stdout="",
            stderr="bad revision",
        )

        with patch.object(translate.subprocess, "run", return_value=failed_diff):
            with self.assertRaisesRegex(RuntimeError, "bad revision"):
                translate.detect_manual_translations()

    def test_manual_translation_detection_can_be_disabled(self):
        with (
            patch.object(translate, "TRANSLATE_SKIP_MANUAL", True),
            patch.object(translate.subprocess, "run") as run_diff,
        ):
            self.assertEqual(translate.detect_manual_translations(), set())

        run_diff.assert_not_called()


if __name__ == "__main__":
    unittest.main()
