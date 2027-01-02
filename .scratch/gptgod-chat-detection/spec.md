# GPT-GOD chat hostname recognition

## Request and scope

The reported URL `https://gptgod.chat/profile/profile` must resolve to the existing GPT-GOD site type. This change covers hostname classification. Authenticated `.chat` account confirmation, save/readback and account-service routing remain separate work.

The shared report also named `https://token.stellaisle.com/keys`. That deployment is handled separately and is outside this change.

## Investigation on 2027-01-02

At baseline `7ce4653794bc464ac249734948368fa3656ed9ce`, GPT-GOD detection recognized only `gptgod.online`. Version 4.17.0 used the same list. Chromium runs against both versions returned an unrecognized site type for the reported `.chat` URL.

Both console origins served the same Umi application shell. An authorized browser session was authenticated on `.chat` while `.online` redirected to login. Matching application assets therefore do not establish a shared browser session or account origin. No cross-origin account equivalence is asserted.

## Implementation and preserved contracts

`GPTGOD_DETECTION_HOSTNAMES` extends the existing canonical hostname list with `gptgod.chat`. Only the detection declaration uses the new list. Account defaults, recognized account hosts, browser identity, content-session extraction, Cookie sessions, storage origin, duplicate matching and API/inference routes retain their existing `.online` owners. Existing accounts need no migration.

The focused regression tests cover the reported path, hostname case normalization, the existing `.online` hostname and five nonmatching hosts. The service classifier performs no page probe for the recognized hosts. Account confirmation remains a later operation with its existing origin requirements.

## Evidence and remaining decision

Implementation revision `37ecf387dab2dadc2557a8b8867aaa5958d716af` passed the focused detector tests, related regression tests, compile and Chrome production build. A real Chromium add-account dialog selected GPT-GOD for `.chat` and continued to display the account-confirmation warning. No `.chat` account was saved.

The original issue is [GPT-GOD support #866](https://github.com/qixing-jk/all-api-hub/issues/866). Its [2027-01-02 comment](https://github.com/qixing-jk/all-api-hub/issues/866#issuecomment-8298224894) supplies the `.chat` address. Use a non-closing reference because the historical issue covers broader capabilities.

Any future `.chat` account support needs an explicit origin/storage decision and authenticated onboarding, saved readback and affected service verification. Avoid automatically redirecting `.chat` credentials to `.online` based only on matching branding or assets.

The maintained local [acceptance report](report.md), [acceptance summary](acceptance.md) and [PR proposal](proposal.md) are deliberately ignored review artifacts retained with this worktree.
