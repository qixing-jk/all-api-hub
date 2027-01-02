# Changelog

## [4.18.0](https://github.com/qixing-jk/all-api-hub/compare/v4.17.0...v4.18.0) (2027-01-02)


### Features

* **account:** clarify gated check-in filters and row reasons ([#2310](https://github.com/qixing-jk/all-api-hub/issues/2310)) ([f6f038c](https://github.com/qixing-jk/all-api-hub/commit/f6f038c9e84292cb0f38faeb0184232dca121dd5))
* identify development extension content surfaces ([#2297](https://github.com/qixing-jk/all-api-hub/issues/2297)) ([11ddddd](https://github.com/qixing-jk/all-api-hub/commit/11ddddd3a311a76d98b7bab369d609f028743022))
* **key-management:** combine status filtering with batch selection ([#2307](https://github.com/qixing-jk/all-api-hub/issues/2307)) ([079c7a1](https://github.com/qixing-jk/all-api-hub/commit/079c7a1d76bd6b608d6bd4b9cdf581482cfc05bc))
* **magpie:** default imports to the provider list and offer model source choices ([#2283](https://github.com/qixing-jk/all-api-hub/issues/2283)) ([57afab0](https://github.com/qixing-jk/all-api-hub/commit/57afab0927d8884a667c65d5db22f4a5bc9b5e23))
* **model-list:** add batch actions and selectable verification ([#2304](https://github.com/qixing-jk/all-api-hub/issues/2304)) ([7ce4653](https://github.com/qixing-jk/all-api-hub/commit/7ce4653794bc464ac249734948368fa3656ed9ce))
* **site-announcements:** group and filter check results ([#2291](https://github.com/qixing-jk/all-api-hub/issues/2291)) ([3fbb275](https://github.com/qixing-jk/all-api-hub/commit/3fbb275b948e28b3a06b8d8d4fec77bdff68a774))
* **verification:** guide Responses selection for explicit routes and disabled Chat ([#2288](https://github.com/qixing-jk/all-api-hub/issues/2288)) ([5fcfc92](https://github.com/qixing-jk/all-api-hub/commit/5fcfc92db0144afd8c92a9a6a1c095059a132b9d))
* **verification:** preselect OpenCode for its API address ([#2305](https://github.com/qixing-jk/all-api-hub/issues/2305)) ([c52f6a2](https://github.com/qixing-jk/all-api-hub/commit/c52f6a2e6724844d1547f992195f63b1c7e8d55b))


### Bug Fixes

* **accounts:** align filtered usage rows with the full filter width ([#2249](https://github.com/qixing-jk/all-api-hub/issues/2249)) ([2197132](https://github.com/qixing-jk/all-api-hub/commit/21971326821620d870f4bc21924cd8d55c9a267d))
* **accounts:** show readable reporting periods and reset times ([#2267](https://github.com/qixing-jk/all-api-hub/issues/2267)) ([1497fb9](https://github.com/qixing-jk/all-api-hub/commit/1497fb940b6ed685958dc1fa37bb45924311e1a9))
* **api-credentials:** clarify stale balances and report refresh failures ([#2277](https://github.com/qixing-jk/all-api-hub/issues/2277)) ([9cc2cc2](https://github.com/qixing-jk/all-api-hub/commit/9cc2cc2045f036256c324f35032f535a03be4a47))
* **auto-checkin:** count same-day duplicate skips as already checked in ([#2281](https://github.com/qixing-jk/all-api-hub/issues/2281)) ([8f22594](https://github.com/qixing-jk/all-api-hub/commit/8f22594cb51a4e320c728cc6387bcfe493128205))
* **checkin:** borrow Turnstile and ALTCHA proofs for check-ins ([#2293](https://github.com/qixing-jk/all-api-hub/issues/2293)) ([e649d64](https://github.com/qixing-jk/all-api-hub/commit/e649d6426784cfcff17e78a538fd11528cfb1844))
* **checkin:** classify read-only verification after a skipped run ([#2265](https://github.com/qixing-jk/all-api-hub/issues/2265)) ([e783e0f](https://github.com/qixing-jk/all-api-hub/commit/e783e0fe5685592d1beb6820c74a1cf0aaa8116e))
* clarify duplicate channel confirmation ([#2309](https://github.com/qixing-jk/all-api-hub/issues/2309)) ([942e42c](https://github.com/qixing-jk/all-api-hub/commit/942e42ce95fc731317468a42e63ec66654748fda))
* clean linked GPT Load credentials by native id ([#2269](https://github.com/qixing-jk/all-api-hub/issues/2269)) ([583e662](https://github.com/qixing-jk/all-api-hub/commit/583e662d394eee96195f6ca6c07d59da972a8f87))
* **cli-proxy:** verify linked cleanup with fresh key readback ([#2282](https://github.com/qixing-jk/all-api-hub/issues/2282)) ([0cf7826](https://github.com/qixing-jk/all-api-hub/commit/0cf78261da5d1053106d23e4b653c833b3d4da2d))
* **key-management:** distinguish failed checks from unfinished channel cleanup ([#2284](https://github.com/qixing-jk/all-api-hub/issues/2284)) ([9be52f0](https://github.com/qixing-jk/all-api-hub/commit/9be52f078fc853038a6cfaeb80ea8cbbabf78ad1))
* **magpie:** clean up matching channels when deleting API keys ([#2263](https://github.com/qixing-jk/all-api-hub/issues/2263)) ([d66494c](https://github.com/qixing-jk/all-api-hub/commit/d66494c655331520d107a2ec5073eeba86bab696))
* **model-keys:** include LaoZhang token fallback groups ([#2306](https://github.com/qixing-jk/all-api-hub/issues/2306)) ([47ca8ee](https://github.com/qixing-jk/all-api-hub/commit/47ca8ee166b8ac3be3cdebaea7565d49da0dd16c))
* **model-keys:** respect New API auto-group boundaries ([#2303](https://github.com/qixing-jk/all-api-hub/issues/2303)) ([e68a90c](https://github.com/qixing-jk/all-api-hub/commit/e68a90c8db74a1c7d9bc75be7dc7e1e1fc5f7338))
* **model-list:** check effective groups before quick key creation ([#2261](https://github.com/qixing-jk/all-api-hub/issues/2261)) ([c778ddd](https://github.com/qixing-jk/all-api-hub/commit/c778dddecd8f8f040469cb8d17d72f2dc3375450))
* **site-announcements:** keep the list in place when marking one announcement as read ([#2266](https://github.com/qixing-jk/all-api-hub/issues/2266)) ([5622fc7](https://github.com/qixing-jk/all-api-hub/commit/5622fc7279af115e9a2dd09a21e18cbc7872a2cc))
* **sub2api:** name automatically created keys after their groups ([#2287](https://github.com/qixing-jk/all-api-hub/issues/2287)) ([4e18a2b](https://github.com/qixing-jk/all-api-hub/commit/4e18a2b2bf0c6615a73d27e121db3509f83d9161))
* **tooling:** deduplicate symlinked primary checkout in local env loader ([#2254](https://github.com/qixing-jk/all-api-hub/issues/2254)) ([2d2d435](https://github.com/qixing-jk/all-api-hub/commit/2d2d435e09ab205e63fde105b281c17fd77e355f))
* **verification:** guide unauthorized-client model-list recovery ([#2308](https://github.com/qixing-jk/all-api-hub/issues/2308)) ([de894e7](https://github.com/qixing-jk/all-api-hub/commit/de894e7403349b1b72f242488b8935edde54fb7c))
* **verification:** present recoverable authenticity batch outcomes ([#2302](https://github.com/qixing-jk/all-api-hub/issues/2302)) ([e690374](https://github.com/qixing-jk/all-api-hub/commit/e69037481400edbbc78fe2407957865b295a3728))
* **verification:** restore saved history and keep live results on their original key and model ([#2262](https://github.com/qixing-jk/all-api-hub/issues/2262)) ([5b5b87f](https://github.com/qixing-jk/all-api-hub/commit/5b5b87f34b5fa4f90703acd5a42eff74442d952e))
* **web-api-check:** keep model fetch failures visible ([#2315](https://github.com/qixing-jk/all-api-hub/issues/2315)) ([d0737f9](https://github.com/qixing-jk/all-api-hub/commit/d0737f97ac098ec04aa505a5cc1d5790bdea6832))


### Performance Improvements

* **accounts:** skip unused key detail reads during repair ([#2270](https://github.com/qixing-jk/all-api-hub/issues/2270)) ([2c4750b](https://github.com/qixing-jk/all-api-hub/commit/2c4750b80bef30ded834c26ff132f2b60133b49b))
* **batch-import:** avoid identity reads for New API single-key creates ([#2312](https://github.com/qixing-jk/all-api-hub/issues/2312)) ([393dde4](https://github.com/qixing-jk/all-api-hub/commit/393dde4c8d09787fc9a4494eb2b67bfe77dc18da))
* **batch-import:** speed up large import previews ([#2300](https://github.com/qixing-jk/all-api-hub/issues/2300)) ([6caae7a](https://github.com/qixing-jk/all-api-hub/commit/6caae7a16bbc936f447711983d42aba76ceeea30))
* **tooling:** schedule local checks across linked worktrees by default ([#2251](https://github.com/qixing-jk/all-api-hub/issues/2251)) ([05679b8](https://github.com/qixing-jk/all-api-hub/commit/05679b860ee3b2083c86ff88e02eb5897d474136))

## [4.17.0](https://github.com/qixing-jk/all-api-hub/compare/v4.16.0...v4.17.0) (2026-12-28)


### Features

* **accounts:** create keys in the background and show results in the account list ([#2217](https://github.com/qixing-jk/all-api-hub/issues/2217)) ([824a19c](https://github.com/qixing-jk/all-api-hub/commit/824a19c0d6f4a605a27cf1f928953a9fcd0c260f))
* **accounts:** fix A6API detection and support Free Tokens check-in ([#2228](https://github.com/qixing-jk/all-api-hub/issues/2228)) ([9e47397](https://github.com/qixing-jk/all-api-hub/commit/9e47397809c64f4f4c78b0951365d178cddfc8f1))
* **accounts:** guide login recovery in the account editor ([#2201](https://github.com/qixing-jk/all-api-hub/issues/2201)) ([de77e6f](https://github.com/qixing-jk/all-api-hub/commit/de77e6fe0565b5174681f189c48adc7a190772ae))
* **apione:** support personal accounts, API keys and model pricing ([#2226](https://github.com/qixing-jk/all-api-hub/issues/2226)) ([8cc1097](https://github.com/qixing-jk/all-api-hub/commit/8cc109790da52b29413e8a6a16cfb7704ea70cb3))
* **balance-history:** compare archived balances with wallet history ([#2197](https://github.com/qixing-jk/all-api-hub/issues/2197)) ([e8a5696](https://github.com/qixing-jk/all-api-hub/commit/e8a5696a24d1febd19378e4ddbd3a2d05df16d69))
* **checkin:** claim eligible daily rewards from the Infistar Rewards Center ([#2213](https://github.com/qixing-jk/all-api-hub/issues/2213)) ([eb015f7](https://github.com/qixing-jk/all-api-hub/commit/eb015f713b54dbd48c5f568197dfcc877e544cfd))
* **checkin:** discover Xmiaom daily rewards and verify the dashboard session ([#2221](https://github.com/qixing-jk/all-api-hub/issues/2221)) ([cb0415e](https://github.com/qixing-jk/all-api-hub/commit/cb0415efd2807ea22b3a1f4c0172cc580ec2b8b2))
* **checkin:** prefill long check-in reports on GitHub ([#2244](https://github.com/qixing-jk/all-api-hub/issues/2244)) ([12f21de](https://github.com/qixing-jk/all-api-hub/commit/12f21deb4552d8575039cae7d54cfb48b81bab51))
* **checkin:** support automatic daily check-in for NBAPI ([#2212](https://github.com/qixing-jk/all-api-hub/issues/2212)) ([45c6602](https://github.com/qixing-jk/all-api-hub/commit/45c6602d79323ea1de2d64c305aab0896a7d8b24))
* **checkin:** support daily check-in on zdxjl.com ([#2214](https://github.com/qixing-jk/all-api-hub/issues/2214)) ([fac4ebd](https://github.com/qixing-jk/all-api-hub/commit/fac4ebdffb4543af654de648c4c77d357c1f9254))
* **checkin:** support Huaqiangbei AI daily check-in on Sub2API ([#2215](https://github.com/qixing-jk/all-api-hub/issues/2215)) ([5cb35ee](https://github.com/qixing-jk/all-api-hub/commit/5cb35ee7cc8d2ee78cc458b5bfb6d78aa94be792))
* **checkin:** support OmniAi daily check-in on Sub2API ([#2209](https://github.com/qixing-jk/all-api-hub/issues/2209)) ([c177817](https://github.com/qixing-jk/all-api-hub/commit/c1778178b9a03278d2ef2116b42ef34715f1e464))
* **credentials:** show quota forecasts and alert on low allowance and key expiry ([#2216](https://github.com/qixing-jk/all-api-hub/issues/2216)) ([3e34e1c](https://github.com/qixing-jk/all-api-hub/commit/3e34e1cbb069b0a383f8160cd498211ca33d5b20))
* **keys:** find full keys and fragments while keeping results masked ([#2192](https://github.com/qixing-jk/all-api-hub/issues/2192)) ([7e4865c](https://github.com/qixing-jk/all-api-hub/commit/7e4865ccdd28f61ed5fe44408b8c71e79d684007))
* **model-list:** clarify catalog access and preview model-specific time slots ([#2193](https://github.com/qixing-jk/all-api-hub/issues/2193)) ([c26a402](https://github.com/qixing-jk/all-api-hub/commit/c26a402445febbfa598aaa8fc334305b39c7e814))
* **options:** switch between models and keys from a shared account bar ([#2247](https://github.com/qixing-jk/all-api-hub/issues/2247)) ([bbb8bb9](https://github.com/qixing-jk/all-api-hub/commit/bbb8bb98cc5674ae786590a08dc0a47f9f11d443))
* **theme:** use neutral grays for default dark surfaces ([#2222](https://github.com/qixing-jk/all-api-hub/issues/2222)) ([a58ad84](https://github.com/qixing-jk/all-api-hub/commit/a58ad848d1aab3085b1f020a13038f19deb5540c))
* **verification:** keep model IDs when switching API types or simulated clients ([#2233](https://github.com/qixing-jk/all-api-hub/issues/2233)) ([322ab77](https://github.com/qixing-jk/all-api-hub/commit/322ab77052f4543b448f41eb9bcc0f58f5f47ff8))
* **verification:** offer a switch to OpenAI for Responses-only errors ([#2232](https://github.com/qixing-jk/all-api-hub/issues/2232)) ([7031ea7](https://github.com/qixing-jk/all-api-hub/commit/7031ea72259c5ce87265cebc9f77e1bcafbf356a))
* **verification:** offer opt-in similarity probes for unlisted model IDs ([#2237](https://github.com/qixing-jk/all-api-hub/issues/2237)) ([872f966](https://github.com/qixing-jk/all-api-hub/commit/872f96660ef33f00f71e1cb2a16a43cd1a733f68))
* **web-ai-api-check:** minimize tests and resume unsaved drafts on the same page ([#2234](https://github.com/qixing-jk/all-api-hub/issues/2234)) ([74cea80](https://github.com/qixing-jk/all-api-hub/commit/74cea804469b876841b0d1cbdb0c302246079f10))


### Bug Fixes

* **accounts:** open the CubeAI dashboard from account and check-in actions ([#2211](https://github.com/qixing-jk/all-api-hub/issues/2211)) ([5af2ddc](https://github.com/qixing-jk/all-api-hub/commit/5af2ddc07794e83238dfa8908993dfbaeede86d8))
* **accounts:** preserve console login cookies and isolate them across requests and retries ([#2183](https://github.com/qixing-jk/all-api-hub/issues/2183)) ([6cd4786](https://github.com/qixing-jk/all-api-hub/commit/6cd47866dcc03913e7059d629408b351857ecb4f))
* **accounts:** recover New API access token setup and guide OAuth verification ([#2241](https://github.com/qixing-jk/all-api-hub/issues/2241)) ([c2766e0](https://github.com/qixing-jk/all-api-hub/commit/c2766e0a3c47bd4e22849ec99a511d4402da1861))
* **accounts:** support separate Xiaoen accounts on both consoles ([#2208](https://github.com/qixing-jk/all-api-hub/issues/2208)) ([12dce2b](https://github.com/qixing-jk/all-api-hub/commit/12dce2b4b0ea64e65698479df945e8ee83cff0f9))
* **accounts:** verify saved Cookie refreshes and restart paginated reads after recovery ([#2227](https://github.com/qixing-jk/all-api-hub/issues/2227)) ([1bc955c](https://github.com/qixing-jk/all-api-hub/commit/1bc955cfec235ed694bcc66e41d80fd5f31aafe1))
* **apione:** ignore the display ellipsis when comparing saved keys ([#2238](https://github.com/qixing-jk/all-api-hub/issues/2238)) ([34bffe9](https://github.com/qixing-jk/all-api-hub/commit/34bffe91015d7e77962468a3af07334a28eab0cc))
* **apione:** match public group rates, context tiers and media prices ([#2240](https://github.com/qixing-jk/all-api-hub/issues/2240)) ([7c5a735](https://github.com/qixing-jk/all-api-hub/commit/7c5a735aee5307140102acb02c76e6c26de3991d))
* **apione:** restore model list actions for personal accounts ([#2243](https://github.com/qixing-jk/all-api-hub/issues/2243)) ([ecee7a4](https://github.com/qixing-jk/all-api-hub/commit/ecee7a4e8dc3a108327d9f9ef34d0e2429785fa3))
* **checkin:** automate Stellaisle daily check-in through the website ([#2210](https://github.com/qixing-jk/all-api-hub/issues/2210)) ([6ef4fb2](https://github.com/qixing-jk/all-api-hub/commit/6ef4fb26ee8b4acec65655a8b9e5d3297610491e))
* **checkin:** ignore failures superseded by a newer method probe ([#2204](https://github.com/qixing-jk/all-api-hub/issues/2204)) ([7b040e5](https://github.com/qixing-jk/all-api-hub/commit/7b040e5d305f79e6f567635ee0d8e86057e2b990))
* **checkin:** select a matching Sub2API method when other routes return JSON 404 or 405 ([#2199](https://github.com/qixing-jk/all-api-hub/issues/2199)) ([441d6d3](https://github.com/qixing-jk/all-api-hub/commit/441d6d376f1922c5d5489c981e5e733e1ebc34a5))
* **detection:** recognize New API consoles without version headers ([#2184](https://github.com/qixing-jk/all-api-hub/issues/2184)) ([1427822](https://github.com/qixing-jk/all-api-hub/commit/14278227248174e806402dde911685e2ce9999ad))
* **lint:** preserve the full ESLint cache during uncached fixes ([#2194](https://github.com/qixing-jk/all-api-hub/issues/2194)) ([9a5778d](https://github.com/qixing-jk/all-api-hub/commit/9a5778dc213dc6e82d4f5ba7f8c012b2b8ec6a11))
* **models:** keep grouped offers reachable and stabilize scheduled compatibility tests ([#2219](https://github.com/qixing-jk/all-api-hub/issues/2219)) ([87ca278](https://github.com/qixing-jk/all-api-hub/commit/87ca278ba0d87e05fdf0e4e26fe60141ce641c95))
* **options:** improve search breadcrumb contrast in default dark mode ([#2242](https://github.com/qixing-jk/all-api-hub/issues/2242)) ([d95300c](https://github.com/qixing-jk/all-api-hub/commit/d95300c369c72471d4bc9775b74b372421e16b55))
* **popup:** make room for accounts below the balance summary ([#2191](https://github.com/qixing-jk/all-api-hub/issues/2191)) ([ba1ecae](https://github.com/qixing-jk/all-api-hub/commit/ba1ecae6bcc4eb4b861d0dfde74b4fcd719f8562))
* preserve rate-limit certainty for dispatched mutations ([#2189](https://github.com/qixing-jk/all-api-hub/issues/2189)) ([5e752f8](https://github.com/qixing-jk/all-api-hub/commit/5e752f8837712a9ef84cd02793dde213180f0e5e))
* respect site rate limits during model sync, site detection and verified check-ins ([#2235](https://github.com/qixing-jk/all-api-hub/issues/2235)) ([c062171](https://github.com/qixing-jk/all-api-hub/commit/c06217112ea909c815f74b35ad086ba0ed2ff918))
* **verification:** preserve probe criteria and offer one-click CLI retries ([#2248](https://github.com/qixing-jk/all-api-hub/issues/2248)) ([e53c952](https://github.com/qixing-jk/all-api-hub/commit/e53c952552f1dc915d3c0ec78b44112a3ee7bf8f))
* **web-ai-api-check:** hide stale results when the test target changes ([#2230](https://github.com/qixing-jk/all-api-hub/issues/2230)) ([41e6856](https://github.com/qixing-jk/all-api-hub/commit/41e68561cc20bdb2c5588d51bf06ec0681ecd1de))
* **web-ai-api-check:** recognize Base64 keys with a trailing newline ([#2225](https://github.com/qixing-jk/all-api-hub/issues/2225)) ([b841c3c](https://github.com/qixing-jk/all-api-hub/commit/b841c3ce73d1b9a84979efa06b62b40138e36c8f))


### Performance Improvements

* **accounts:** avoid page-wide style recalculation while scrolling ([#2206](https://github.com/qixing-jk/all-api-hub/issues/2206)) ([4791b02](https://github.com/qixing-jk/all-api-hub/commit/4791b02dc6250182011c8694b8a6de745b2e142a))
* **accounts:** reduce storage reads and writes during batch refresh ([#2203](https://github.com/qixing-jk/all-api-hub/issues/2203)) ([4fae0c7](https://github.com/qixing-jk/all-api-hub/commit/4fae0c7c218725d6991b35a4c2592ee04577f734))
* **keys:** batch account updates and reduce remounts when clearing search ([#2202](https://github.com/qixing-jk/all-api-hub/issues/2202)) ([681f455](https://github.com/qixing-jk/all-api-hub/commit/681f45577ce26163b2502aa5824315dec5a6d0f3))
* **model-list:** reuse refreshed prices across account switches and batch cache updates ([#2198](https://github.com/qixing-jk/all-api-hub/issues/2198)) ([1a3ddad](https://github.com/qixing-jk/all-api-hub/commit/1a3ddad2357b5d42188705fc900af838854a2c20))
* **model-list:** speed up search, filter resets and price comparison ([#2200](https://github.com/qixing-jk/all-api-hub/issues/2200)) ([b1f6ffc](https://github.com/qixing-jk/all-api-hub/commit/b1f6ffc223773d664fb10a01b03884ed1210e8cb))
* **star-promotion:** count accounts in one read and preserve baselines on failure ([#2207](https://github.com/qixing-jk/all-api-hub/issues/2207)) ([24cbf1d](https://github.com/qixing-jk/all-api-hub/commit/24cbf1dcc58604625586269f8ea9ae58ddad76bb))
* **tooling:** batch staged typography reads for multiple files ([#2205](https://github.com/qixing-jk/all-api-hub/issues/2205)) ([ed0e936](https://github.com/qixing-jk/all-api-hub/commit/ed0e9368c3cff49eba82492cb0e576f85481b385))
* **tooling:** cache local format checks and parallelize staged i18n checks ([#2224](https://github.com/qixing-jk/all-api-hub/issues/2224)) ([2b9606d](https://github.com/qixing-jk/all-api-hub/commit/2b9606d1d7eebc923544222da9af1386248c3923))
* **tooling:** warm the first TypeScript check in linked worktrees ([#2195](https://github.com/qixing-jk/all-api-hub/issues/2195)) ([b930408](https://github.com/qixing-jk/all-api-hub/commit/b93040840aa744d6d4c1100117a4e31c6fa914d5))


### Reverts

* **theme:** restore dark colors and tab gradients from before [#2222](https://github.com/qixing-jk/all-api-hub/issues/2222) ([#2236](https://github.com/qixing-jk/all-api-hub/issues/2236)) ([97410e7](https://github.com/qixing-jk/all-api-hub/commit/97410e72e17ad7d1e1d3ae9e40e3c0034fb9a3cd))

## [4.16.0](https://github.com/qixing-jk/all-api-hub/compare/v4.15.0...v4.16.0) (2026-12-24)


### Features

* **account:** add NofxOne account detection, points and read-only keys ([#2136](https://github.com/qixing-jk/all-api-hub/issues/2136)) ([0644495](https://github.com/qixing-jk/all-api-hub/commit/0644495fd7a45f972fc8123ee6f340a7ee5648c2))
* **accounts:** help users identify and fix unrecognized site types ([#2169](https://github.com/qixing-jk/all-api-hub/issues/2169)) ([bf64f81](https://github.com/qixing-jk/all-api-hub/commit/bf64f8137f0853f0a19245bf1ae5de35996efc16))
* **accounts:** show WorkBuddy personal credits with origin-bound Cookie authentication ([#2171](https://github.com/qixing-jk/all-api-hub/issues/2171)) ([00d1324](https://github.com/qixing-jk/all-api-hub/commit/00d13248a9cffa135baae82af70ea4666790aa9d))
* **accounts:** support Weiwan storefronts ([#2122](https://github.com/qixing-jk/all-api-hub/issues/2122)) ([b7766f6](https://github.com/qixing-jk/all-api-hub/commit/b7766f66cd4f9be6d7afd07c4a933568040b3962))
* **check-in:** support Xishu API daily check-in for Sub2API accounts ([#2150](https://github.com/qixing-jk/all-api-hub/issues/2150)) ([213ff69](https://github.com/qixing-jk/all-api-hub/commit/213ff69ba8a85b82bfc8a033e14a0a4e26f7b0d4))
* **checkin:** add daily credit check-in for personal WorkBuddy accounts ([#2178](https://github.com/qixing-jk/all-api-hub/issues/2178)) ([bdb900a](https://github.com/qixing-jk/all-api-hub/commit/bdb900a324f1f8f0628985496bd4b9fd32760688))
* **checkin:** let users take over verification and choose how to be reminded ([#2140](https://github.com/qixing-jk/all-api-hub/issues/2140)) ([626e710](https://github.com/qixing-jk/all-api-hub/commit/626e71089d990173bff6ba52d5b4653b16612cc0))
* **checkin:** support Cap verification for New API daily check-ins ([#2166](https://github.com/qixing-jk/all-api-hub/issues/2166)) ([32aae84](https://github.com/qixing-jk/all-api-hub/commit/32aae840a533696ffa48906acc1203f7232b37bb))
* **checkin:** support daily balance top-ups on openminds.one ([#2145](https://github.com/qixing-jk/all-api-hub/issues/2145)) ([ced3a5d](https://github.com/qixing-jk/all-api-hub/commit/ced3a5df45af0acb8926161f041e064e02899dcb))
* **checkin:** support daily check-in for JarvisAI Sub2API accounts ([#2153](https://github.com/qixing-jk/all-api-hub/issues/2153)) ([5c9d0ad](https://github.com/qixing-jk/all-api-hub/commit/5c9d0ad5d70f750a37dad1d2e9a60712000a6977))
* **checkin:** support GuGuGa API daily check-in on Sub2API ([#2149](https://github.com/qixing-jk/all-api-hub/issues/2149)) ([255794d](https://github.com/qixing-jk/all-api-hub/commit/255794d6f68d0c10dbed7416f61109c8c8ee98f6))
* **checkin:** support Hanhegufei daily check-in for Sub2API accounts ([#2155](https://github.com/qixing-jk/all-api-hub/issues/2155)) ([b1a495d](https://github.com/qixing-jk/all-api-hub/commit/b1a495d555c3978c33a3ab739d15f16d237304d6))
* **checkin:** support Kakou AI daily web check-in ([#2152](https://github.com/qixing-jk/all-api-hub/issues/2152)) ([706a8ac](https://github.com/qixing-jk/all-api-hub/commit/706a8ac228fd25bda4df2ce7bb0bbd13ae4937d0))
* **checkin:** support Suixiang daily check-in with manual verification ([#2179](https://github.com/qixing-jk/all-api-hub/issues/2179)) ([66de6bf](https://github.com/qixing-jk/all-api-hub/commit/66de6bf87d54c613e9e67a48e5e9fe58f3361f4d))
* **checkin:** support Wuxiankeneng daily check-in for Sub2API accounts ([#2154](https://github.com/qixing-jk/all-api-hub/issues/2154)) ([e8f1402](https://github.com/qixing-jk/all-api-hub/commit/e8f140231f8a405d2cae98d050d293e15186f8ec))
* **checkin:** support YBO daily check-in for Sub2API accounts ([#2146](https://github.com/qixing-jk/all-api-hub/issues/2146)) ([0700f3c](https://github.com/qixing-jk/all-api-hub/commit/0700f3cb51bcd48248a901f8f0b5b7457dd75bdb))
* **export:** unify gateway and Kilo Code batch exports for keys and credentials ([#2144](https://github.com/qixing-jk/all-api-hub/issues/2144)) ([7a27276](https://github.com/qixing-jk/all-api-hub/commit/7a2727643e362c6c978bb10d5bd9fb2a8cfaa47d))
* **gptgod:** support accounts, native keys, route pricing and redemption ([#2130](https://github.com/qixing-jk/all-api-hub/issues/2130)) ([b21099b](https://github.com/qixing-jk/all-api-hub/commit/b21099bd7148d751e4a45e65f029667d12895985))
* **model-list:** compare route prices by meter within one account ([#2162](https://github.com/qixing-jk/all-api-hub/issues/2162)) ([2ddf602](https://github.com/qixing-jk/all-api-hub/commit/2ddf6020e94dc4fe42b579d408f1b3628a223b0f))
* **model-list:** simplify source selection and keep quotes visible while filtering ([#2142](https://github.com/qixing-jk/all-api-hub/issues/2142)) ([ac038be](https://github.com/qixing-jk/all-api-hub/commit/ac038beed7178c30167843741217351597992fd1))
* **models:** preview scheduled prices and compare tiers on model cards ([c0c441d](https://github.com/qixing-jk/all-api-hub/commit/c0c441d239e0a4f3f0eb78226dc226f4fa892525))
* **models:** search groups and compare routes on model cards ([#2159](https://github.com/qixing-jk/all-api-hub/issues/2159)) ([3416194](https://github.com/qixing-jk/all-api-hub/commit/3416194bd2204a20bb0c3c440fec312721337183))
* **sub2api:** support Luna AI browser sessions, daily check-in and model pricing ([#2123](https://github.com/qixing-jk/all-api-hub/issues/2123)) ([a854af1](https://github.com/qixing-jk/all-api-hub/commit/a854af12695f0f58ee231d591b9ca3e96ff218c0))
* **ui:** keep list selection actions within reach in a shared bottom bar ([#2143](https://github.com/qixing-jk/all-api-hub/issues/2143)) ([3197c85](https://github.com/qixing-jk/all-api-hub/commit/3197c8538b66fcec39d615ee6de2e331aff9e87d))
* **usage:** refresh stale history and unify usage analytics ([9618f01](https://github.com/qixing-jk/all-api-hub/commit/9618f01e4d573bc3f660335ff44be2443ac5b5c8))
* **usage:** separate first-token and streaming response timing in history v4 ([6086d90](https://github.com/qixing-jk/all-api-hub/commit/6086d90e1ed72825c374a16be74f60e13b8a7ee8))
* **usage:** separate first-token latency and streaming response time ([8a61afa](https://github.com/qixing-jk/all-api-hub/commit/8a61afa160b15ba62684c3eee50bd7d788009837))


### Bug Fixes

* **accounts:** keep Browser mode after saving a Sub2API account ([#2180](https://github.com/qixing-jk/all-api-hub/issues/2180)) ([dc036da](https://github.com/qixing-jk/all-api-hub/commit/dc036da63c83c52fe4aaf61af1be1843ec38d42e))
* **accounts:** keep bulk actions inside narrow Chrome pages and stabilize compatibility checks ([#2182](https://github.com/qixing-jk/all-api-hub/issues/2182)) ([fe483f5](https://github.com/qixing-jk/all-api-hub/commit/fe483f52ed3ee884fe4d8c1882ac6b740fb073f2))
* **accounts:** verify saved EMRank and VoAPI v2 sessions before recovery ([#2181](https://github.com/qixing-jk/all-api-hub/issues/2181)) ([ffb7b26](https://github.com/qixing-jk/all-api-hub/commit/ffb7b2648081a2412edd9425a9b9616a54eaa38e))
* **balance-history:** show signed balances and net changes in pie charts ([#2158](https://github.com/qixing-jk/all-api-hub/issues/2158)) ([786deea](https://github.com/qixing-jk/all-api-hub/commit/786deea561e925f0f75b53d40db613405beac063))
* **checkin:** serialize grant history writes with account edits ([#2157](https://github.com/qixing-jk/all-api-hub/issues/2157)) ([327d031](https://github.com/qixing-jk/all-api-hub/commit/327d031bbd542e2efaaa731ecf744bb02a461f30))
* **detection:** recognize branded New API consoles for daily check-in ([#2172](https://github.com/qixing-jk/all-api-hub/issues/2172)) ([c671b8f](https://github.com/qixing-jk/all-api-hub/commit/c671b8f1eb66066b9a9a7374bbf40ea0e2b323a0))
* **emrank:** recover saved account refreshes after session expiry ([#2175](https://github.com/qixing-jk/all-api-hub/issues/2175)) ([eea3886](https://github.com/qixing-jk/all-api-hub/commit/eea3886802420da52dd89bf0fc2eecd60e92710b))
* **keys:** resume interrupted key checks and limit concurrency in account batches ([#2151](https://github.com/qixing-jk/all-api-hub/issues/2151)) ([8bd54ae](https://github.com/qixing-jk/all-api-hub/commit/8bd54aeeb569a9cd8175fde6f33aafc16449a9e5))
* **models:** keep grouped prices in view after switching groups ([#2147](https://github.com/qixing-jk/all-api-hub/issues/2147)) ([749cf01](https://github.com/qixing-jk/all-api-hub/commit/749cf01895c48a426eb0c258b6924028505b14ac))
* **models:** preserve preview times and compare applicable route rates ([d2643e5](https://github.com/qixing-jk/all-api-hub/commit/d2643e51b252d74437518ae0f5828ee49c4c93ed))
* **models:** qualify partial comparisons and restore live base rates ([18e0799](https://github.com/qixing-jk/all-api-hub/commit/18e079982136cd660affa33ea3f021a03b04e610))
* **models:** retain inherited tier rates and live route comparisons ([992ad90](https://github.com/qixing-jk/all-api-hub/commit/992ad90b43c3bdd483d11eecca46781b47b360d1))
* **models:** scope preview meter requirements to comparable routes ([fcae528](https://github.com/qixing-jk/all-api-hub/commit/fcae528e1ce1fddef9c0aae5d1d95b517beae045))
* **models:** sync main and align previewed route rates with comparison prices ([8951b22](https://github.com/qixing-jk/all-api-hub/commit/8951b22d50c19f099c51191e282d4951edb8e3d8))
* **models:** withhold the minimum when timed route prices are missing ([80bb65c](https://github.com/qixing-jk/all-api-hub/commit/80bb65c4df22b015995b76cddbcc69a5ac79bdd4))
* **nofxone:** recover signed-out saved refreshes with a verified browser session ([#2177](https://github.com/qixing-jk/all-api-hub/issues/2177)) ([46ee207](https://github.com/qixing-jk/all-api-hub/commit/46ee2075ceeb78449bab6b3d5fe0185026751dc1))
* **oauth:** wait for verification and surface sign-in reminders ([#2164](https://github.com/qixing-jk/all-api-hub/issues/2164)) ([97c66f1](https://github.com/qixing-jk/all-api-hub/commit/97c66f1bb134b8329b9f24d8230d9baf12a8029c))
* recover challenged API key reads and New API access token checks ([#2137](https://github.com/qixing-jk/all-api-hub/issues/2137)) ([c220b1a](https://github.com/qixing-jk/all-api-hub/commit/c220b1a35ab713a8aa74970da98f47e697af5c02))
* restore Luna sessions on older Chrome and keep model controls responsive ([#2139](https://github.com/qixing-jk/all-api-hub/issues/2139)) ([0bc9ced](https://github.com/qixing-jk/all-api-hub/commit/0bc9ced38f4c5e80952bca9ed403748630fa60bf))
* **ui:** keep account actions visible and preserve keyboard focus in Chrome ([#2160](https://github.com/qixing-jk/all-api-hub/issues/2160)) ([d36109a](https://github.com/qixing-jk/all-api-hub/commit/d36109abd841f86edf1bbe8828726fe47947ada8))
* **usage-history:** guard sync writes against account changes and cancellation ([#2176](https://github.com/qixing-jk/all-api-hub/issues/2176)) ([c0afd3e](https://github.com/qixing-jk/all-api-hub/commit/c0afd3e6e54388885d23253a8c941cb2240948d1))
* **usage:** distinguish missing token counts from measured zeros ([0f3598b](https://github.com/qixing-jk/all-api-hub/commit/0f3598b909fc84c4ae23d8b750306f981b4c5e50))
* **usage:** honor sync controls and report incomplete imports ([3ea3897](https://github.com/qixing-jk/all-api-hub/commit/3ea3897202da3556cc6bf4cc4cdd1156fd546f97))
* **usage:** preserve cursor identity and withhold unverifiable token rates ([62325a4](https://github.com/qixing-jk/all-api-hub/commit/62325a4d17a4c345fd0c66ab1d4f7fa2b5debbbd))
* **usage:** preserve readable history and mixed-source durations during migration ([e0fa28c](https://github.com/qixing-jk/all-api-hub/commit/e0fa28c9a078ed34cc670dce1202b3b13f9ee0b6))
* **usage:** preserve token gaps and timing samples across imports ([4362e98](https://github.com/qixing-jk/all-api-hub/commit/4362e981852e7d608eb8d3b2d849814ff51f7600))
* **usage:** retain missing charges when importing into legacy history ([d6c5a04](https://github.com/qixing-jk/all-api-hub/commit/d6c5a04d3299d5772c2a996d6f6fbe954c372fd5))
* **verification:** clarify authenticity outcomes and retry costs ([#2165](https://github.com/qixing-jk/all-api-hub/issues/2165)) ([388f545](https://github.com/qixing-jk/all-api-hub/commit/388f545b2bdf8284c66afbb812fb6cfbbcca57b7))
* **verification:** isolate workspace sizing from host root fonts ([b73ff23](https://github.com/qixing-jk/all-api-hub/commit/b73ff23af1a9b712cbf68ea5e48454ff7d7c34ef))
* **verification:** keep webpage API checks readable on sites with large root fonts ([bdc5ca1](https://github.com/qixing-jk/all-api-hub/commit/bdc5ca1b92949b9be35cbb283e25ace3c32c56d5))
* **voapi-v2:** prevent account switches during session recovery ([#2173](https://github.com/qixing-jk/all-api-hub/issues/2173)) ([8fef13d](https://github.com/qixing-jk/all-api-hub/commit/8fef13d13f27e75d4687b1d7840be1740465fea7))

## [4.15.0](https://github.com/qixing-jk/all-api-hub/compare/v4.14.0...v4.15.0) (2026-12-18)


### Features

* **accounts:** compare route prices and use eligible keys for each action ([#2105](https://github.com/qixing-jk/all-api-hub/issues/2105)) ([10d01c8](https://github.com/qixing-jk/all-api-hub/commit/10d01c8caa95e50f7df80148d1e89d45debda5a0))
* **accounts:** support BananaRouter accounts, keys and route pricing ([#2087](https://github.com/qixing-jk/all-api-hub/issues/2087)) ([2705fab](https://github.com/qixing-jk/all-api-hub/commit/2705fabafa3e97d210efaf9375462dbd7d24085b))
* **balance-history:** group chart controls and explain pie chart availability ([ed74214](https://github.com/qixing-jk/all-api-hub/commit/ed74214a2bde49abc7c25b4ea3be365b9fcea3cd))
* **balance-history:** guide empty states and clarify refresh scope ([4ab1881](https://github.com/qixing-jk/all-api-hub/commit/4ab1881c0327487b8671e09373a15a05ddd70d65))
* **balance-history:** summarize native balances and refresh missing accounts ([346ecf3](https://github.com/qixing-jk/all-api-hub/commit/346ecf398ddee2ccaf35bb5793f810cf45021451))
* **balance-history:** 按原币汇总余额与收支，支持补抓缺失账户并优化图表布局 ([05e2768](https://github.com/qixing-jk/all-api-hub/commit/05e276836f18832a0c422e60d03c8b8d21bc9eb9))
* **checkin:** support Qingxiang AI daily check-in on Sub2API ([8f240a1](https://github.com/qixing-jk/all-api-hub/commit/8f240a19e3524ecc1490204d5188585b398c56ed))
* **checkin:** support Qingxiang AI daily check-in on Sub2API ([6ea1aae](https://github.com/qixing-jk/all-api-hub/commit/6ea1aae95f415065c997ef0273d5f1371c64fbb2))
* **dev-bridge:** align settings, dialogs and terminal handoff controls ([bfb644d](https://github.com/qixing-jk/all-api-hub/commit/bfb644de52509bd07562d1c824bfcd518cf60882))
* **dev-bridge:** allow normal networking for an explicit check-in run ([6478e95](https://github.com/qixing-jk/all-api-hub/commit/6478e95beec9dd3bef0b7ded44d6f122e37ad7f3))
* **dev-bridge:** authorize selected accounts and generate bridge and backup passwords ([27203c1](https://github.com/qixing-jk/all-api-hub/commit/27203c1e647c049a85bd95fb72f2c4a9d0733826))
* **dev-bridge:** guide local setup and recovery from the enable switch ([0369666](https://github.com/qixing-jk/all-api-hub/commit/036966648fcdc8239e5c4fa142229da1bb0d93b5))
* **dev-bridge:** guide setup, scope account access and unify password generation ([2a11698](https://github.com/qixing-jk/all-api-hub/commit/2a116983d179a5058dea9ee43acb19c7338cf16a))
* **dev-bridge:** observe check-in recovery and configure the result wait ([f749a52](https://github.com/qixing-jk/all-api-hub/commit/f749a526fca3675ac382338f281b1d80a192fcc3))
* **dev-bridge:** optionally preserve account login during verification ([be87177](https://github.com/qixing-jk/all-api-hub/commit/be8717708bc4b179ae8f663200416a42865b3a68))
* **dev-bridge:** separate snapshot and raw grants for account verification ([#2095](https://github.com/qixing-jk/all-api-hub/issues/2095)) ([35819ba](https://github.com/qixing-jk/all-api-hub/commit/35819baf26371dbe17293fb3ed9efd901b14950c))
* **dev:** detect pricing field drift before catalog projection ([#2094](https://github.com/qixing-jk/all-api-hub/issues/2094)) ([61287e2](https://github.com/qixing-jk/all-api-hub/commit/61287e27a6d6e9545f030a76d68cb0ba345fc879))
* **model-list:** choose price currency and compare complete quotes across accounts ([#2086](https://github.com/qixing-jk/all-api-hub/issues/2086)) ([2839309](https://github.com/qixing-jk/all-api-hub/commit/283930956236259fc96f1928a1889e875ea11efa))
* **model-list:** compare group and route quotes on cards and preview them by site ([#2092](https://github.com/qixing-jk/all-api-hub/issues/2092)) ([c952e4b](https://github.com/qixing-jk/all-api-hub/commit/c952e4b5edba97c28790738b7168839f1cc45fd5))
* **qulink:** support points accounts, merchant pricing, keys and daily check-in ([#2106](https://github.com/qixing-jk/all-api-hub/issues/2106)) ([0203644](https://github.com/qixing-jk/all-api-hub/commit/02036448bf01157b978e43a64303029e3b37bbdf))
* **sub2api:** browse the account model plaza and recover with a key ([#2088](https://github.com/qixing-jk/all-api-hub/issues/2088)) ([787ad3b](https://github.com/qixing-jk/all-api-hub/commit/787ad3bc4e2275d1a48d67661b2d8913f91aa928))
* **ui:** guide Balance History, unify page headers and refine empty states ([a1886e6](https://github.com/qixing-jk/all-api-hub/commit/a1886e61fcb9be10610e0a1b4e0ea3cc7d2ca61c))
* **ui:** unify inline password generation for DevBridge and backups ([065d539](https://github.com/qixing-jk/all-api-hub/commit/065d5399972145030d9cf2c34dbf7fa923d0085b))


### Bug Fixes

* **accounts:** recover saved sessions for pricing, keys and usage history ([#2089](https://github.com/qixing-jk/all-api-hub/issues/2089)) ([c9db030](https://github.com/qixing-jk/all-api-hub/commit/c9db030ca9dc381b41b4f8e2fb03d6d2e68ee3a7))
* **balance-history:** explain paused recording after the last account is removed ([59ef193](https://github.com/qixing-jk/all-api-hub/commit/59ef19324296d28d260b3da73bd8ce63fe19f567))
* **balance-history:** keep wallet exclusions and verify missing balances ([5e2c04b](https://github.com/qixing-jk/all-api-hub/commit/5e2c04bd7dafd9a7a8a04b52aaf6c97e28d09b25))
* **balance-history:** preserve wallet totals, drawer focus and readable chart controls ([e5fb6e9](https://github.com/qixing-jk/all-api-hub/commit/e5fb6e9d32ecef1bd6af14c0393436bed2531d6c))
* **checkin:** keep Qingxiang claims and confirmations on the admitted day ([f88a399](https://github.com/qixing-jk/all-api-hub/commit/f88a3997c874c82f588242e27158bca3a1f444b7))
* **checkin:** keep verification and daily runs tied to Qingxiang dates ([09c9b45](https://github.com/qixing-jk/all-api-hub/commit/09c9b457860a4d6ad1f85320b1b10676ed4c9dd9))
* **checkin:** recover New API daily check-ins with account login configured ([#2093](https://github.com/qixing-jk/all-api-hub/issues/2093)) ([796d3b6](https://github.com/qixing-jk/all-api-hub/commit/796d3b61e9e168f5b0f4b4a96313d059d0df9ff4))
* **checkin:** separate Qingxiang grant dates from current account status ([280aae2](https://github.com/qixing-jk/all-api-hub/commit/280aae2a5500cd57fdb8e58ebfbdcdf7c226a770))
* **ci:** retry browser store publications independently ([#2082](https://github.com/qixing-jk/all-api-hub/issues/2082)) ([8c8f771](https://github.com/qixing-jk/all-api-hub/commit/8c8f77109344f8c172d4956972f34ca9d219f372))
* **dev-bridge:** bind verification handoffs to the current grant ([3dbb767](https://github.com/qixing-jk/all-api-hub/commit/3dbb7676a4c0fde1b3bb17fc787f20769cedc10b))
* **dev-bridge:** preserve migrated handoffs across worker restarts ([aaf5443](https://github.com/qixing-jk/all-api-hub/commit/aaf544381ca26420aaf2587221f96ce163656565))
* **dev-bridge:** refresh permissions and keep account state current ([7eccc6d](https://github.com/qixing-jk/all-api-hub/commit/7eccc6d99405384e394da0320af4852b05ede38f))
* **dev:** make React DevTools opt-in and verify the backend before injection ([#2098](https://github.com/qixing-jk/all-api-hub/issues/2098)) ([37e4184](https://github.com/qixing-jk/all-api-hub/commit/37e4184856fd7f9cc5a18c2e5ac47b714aca3192))
* **e2e:** restore tabular model prices and stabilize Chrome compatibility checks ([#2097](https://github.com/qixing-jk/all-api-hub/issues/2097)) ([1653fac](https://github.com/qixing-jk/all-api-hub/commit/1653fac5b45893e791910d733682191c4f4ad22b))
* **e2e:** select the temporary Sub2API key in both catalog fallback pickers ([#2096](https://github.com/qixing-jk/all-api-hub/issues/2096)) ([6492988](https://github.com/qixing-jk/all-api-hub/commit/6492988044372343fb64a37831bc6716ffa681c4))
* **model-list:** separate route selection from rate comparisons ([3e2fdfc](https://github.com/qixing-jk/all-api-hub/commit/3e2fdfc8787838a1f5074739a71e4b86f919f340))
* **model-list:** separate route selection from rate comparisons ([7e4b1f8](https://github.com/qixing-jk/all-api-hub/commit/7e4b1f88d0f92d16ebe963606c1cfd55e74d0738))
* **model-list:** use icon-only site actions for every selected account ([#2099](https://github.com/qixing-jk/all-api-hub/issues/2099)) ([ff11fab](https://github.com/qixing-jk/all-api-hub/commit/ff11fabcd728f0fda466a6f7a8e2fb1658710f25))
* **sub2api:** preserve 12h cache write prices in model pricing ([#2090](https://github.com/qixing-jk/all-api-hub/issues/2090)) ([80c120d](https://github.com/qixing-jk/all-api-hub/commit/80c120dc12fc729e5b57dc6375a877426af57c8d))
* **ui:** align empty state icons and size actions to their labels ([b5bdb5c](https://github.com/qixing-jk/all-api-hub/commit/b5bdb5c1a5f77f2eb763163d3728bdd210e8cdf9))
* **verification:** support model authenticity checks on Chrome 114 ([#2084](https://github.com/qixing-jk/all-api-hub/issues/2084)) ([b34183d](https://github.com/qixing-jk/all-api-hub/commit/b34183d0ea920c5751ff71f8a111cb6b3e74f0e2))

## [4.14.0](https://github.com/qixing-jk/all-api-hub/compare/v4.13.0...v4.14.0) (2026-12-13)


### Features

* **account-dialog:** present protocol migration summary ([#2030](https://github.com/qixing-jk/all-api-hub/issues/2030)) ([c1da666](https://github.com/qixing-jk/all-api-hub/commit/c1da666d74f18cb0441722ef9eea62c7f66dec9d))
* **account-management:** add searchable compact key list ([#2023](https://github.com/qixing-jk/all-api-hub/issues/2023)) ([496ad7c](https://github.com/qixing-jk/all-api-hub/commit/496ad7c9d29d59aa89e64517644b918b7d440507))
* **accounts:** explain quota states in expandable financial summaries ([#2076](https://github.com/qixing-jk/all-api-hub/issues/2076)) ([a0764df](https://github.com/qixing-jk/all-api-hub/commit/a0764df06eaa32461ee40c158ae7e25737b033e3))
* **accounts:** use compact site type search picker ([#2064](https://github.com/qixing-jk/all-api-hub/issues/2064)) ([57f12ed](https://github.com/qixing-jk/all-api-hub/commit/57f12ed73762af6858392203c16e35db98e7ce77))
* **ccswitch:** select and explain supported API formats ([#2028](https://github.com/qixing-jk/all-api-hub/issues/2028)) ([931afcd](https://github.com/qixing-jk/all-api-hub/commit/931afcd5717affbd78d2c263a44bf1019ba8579f))
* **credentials:** batch export saved API credentials to gateways and Kilo Code ([#2077](https://github.com/qixing-jk/all-api-hub/issues/2077)) ([340c9a7](https://github.com/qixing-jk/all-api-hub/commit/340c9a70da9dea9b631916189dfea8bc68b51924))
* **dev-bridge:** add authenticated local data bridge ([#2021](https://github.com/qixing-jk/all-api-hub/issues/2021)) ([176e4ff](https://github.com/qixing-jk/all-api-hub/commit/176e4ff03ef16269001bcc0957023404c64073bc))
* **logging:** export filtered recent logs ([#2029](https://github.com/qixing-jk/all-api-hub/issues/2029)) ([331d492](https://github.com/qixing-jk/all-api-hub/commit/331d4921526beef9edadce45ad31cbfaa8c5bcaa))
* **verification:** check model authenticity and show per-request diagnostics ([#2081](https://github.com/qixing-jk/all-api-hub/issues/2081)) ([f17fa06](https://github.com/qixing-jk/all-api-hub/commit/f17fa06f88af92897c7ba70d9f24c372b7d97965))


### Bug Fixes

* **accounts:** confirm AnyRouter migrations when identity checks are inconclusive ([#2067](https://github.com/qixing-jk/all-api-hub/issues/2067)) ([cb9ca2a](https://github.com/qixing-jk/all-api-hub/commit/cb9ca2a923e283317b6feca0b96ef4d44398d000))
* **announcements:** correct account management links ([77cd840](https://github.com/qixing-jk/all-api-hub/commit/77cd840a37c685b9dda0bf039eb5b559b940fe79))
* **cdp:** isolate worktree profiles and hide Windows WXT ([#2027](https://github.com/qixing-jk/all-api-hub/issues/2027)) ([34b72aa](https://github.com/qixing-jk/all-api-hub/commit/34b72aadcb6788497da136ca73959d1065554b71))
* **checkin:** restore AnyRouter daily check-in ([#2065](https://github.com/qixing-jk/all-api-hub/issues/2065)) ([3d87ac2](https://github.com/qixing-jk/all-api-hub/commit/3d87ac28d690e022f37c834b8273be59da085e82))
* **ci:** respect documentation translation rate limits and allow replay without a PR ([#2078](https://github.com/qixing-jk/all-api-hub/issues/2078)) ([1b5e777](https://github.com/qixing-jk/all-api-hub/commit/1b5e77798a5dae00d0d6ff24ac538e70c672d248))
* **sub2api:** restore Genius Programmer account detection and check-in ([#2066](https://github.com/qixing-jk/all-api-hub/issues/2066)) ([78ece90](https://github.com/qixing-jk/all-api-hub/commit/78ece90ee1f56331c39fa41fadd302a68ee228bb))
* **web-ai-api-check:** avoid inferring base URLs from filenames ([#2068](https://github.com/qixing-jk/all-api-hub/issues/2068)) ([cb0ac0f](https://github.com/qixing-jk/all-api-hub/commit/cb0ac0f54ead11ca92723b3ef0b7f16f5fdf1f8b))

## [4.13.0](https://github.com/qixing-jk/all-api-hub/compare/v4.12.0...v4.13.0) (2026-12-03)


### Features

* **accounts:** support Router Park ([#1988](https://github.com/qixing-jk/all-api-hub/issues/1988)) ([aa98bc1](https://github.com/qixing-jk/all-api-hub/commit/aa98bc14f7568236e7054363dec5c59dd11c17a0))
* **announcements:** surface unread updates across extension headers ([#1997](https://github.com/qixing-jk/all-api-hub/issues/1997)) ([5b014dd](https://github.com/qixing-jk/all-api-hub/commit/5b014dd2cf56e35b013dc1f97a33e4e376913478))
* **checkin:** support ChatflowsAI noon-reset daily claims ([#1930](https://github.com/qixing-jk/all-api-hub/issues/1930)) ([1e29a17](https://github.com/qixing-jk/all-api-hub/commit/1e29a17fe751dd761c0d1447e1f66265f0d162f1))
* **checkin:** support HUBWAY daily check-in ([#1981](https://github.com/qixing-jk/all-api-hub/issues/1981)) ([a7f311e](https://github.com/qixing-jk/all-api-hub/commit/a7f311e7558e308f59c0b16a3a85abe5c6eda8cd))
* **checkin:** support Huihui daily check-in ([#1982](https://github.com/qixing-jk/all-api-hub/issues/1982)) ([69efb22](https://github.com/qixing-jk/all-api-hub/commit/69efb22a7a4ce6c921057e89fbf5d22f2330a1a8))
* **checkin:** support Loxo daily check-in ([#1931](https://github.com/qixing-jk/all-api-hub/issues/1931)) ([7489e92](https://github.com/qixing-jk/all-api-hub/commit/7489e922f9df7fa47169db78d7170a0cb3de11c7))
* **checkin:** support TokenFuture daily check-in ([#1980](https://github.com/qixing-jk/all-api-hub/issues/1980)) ([763fcd6](https://github.com/qixing-jk/all-api-hub/commit/763fcd64024510fb2408818cda6adccaf80b8567))
* **checkin:** support VC daily gifts and structured reward facts ([#1978](https://github.com/qixing-jk/all-api-hub/issues/1978)) ([28746c1](https://github.com/qixing-jk/all-api-hub/commit/28746c1ed5f025f597a468d8bedd407e51bf2a73))
* **key-management:** search full and masked keys locally ([#2019](https://github.com/qixing-jk/all-api-hub/issues/2019)) ([4883b0d](https://github.com/qixing-jk/all-api-hub/commit/4883b0d272bec3777bb68c913862dd93ab61c07e))
* **midcode:** support MidCode accounts, keys, and pricing ([#1972](https://github.com/qixing-jk/all-api-hub/issues/1972)) ([d725e32](https://github.com/qixing-jk/all-api-hub/commit/d725e32c3843e06ad09f92063acf6c1803188483))
* **model-list:** add a free-model filter ([#1974](https://github.com/qixing-jk/all-api-hub/issues/1974)) ([0464c59](https://github.com/qixing-jk/all-api-hub/commit/0464c592f34a50dde2eb80ab348c3ac480caec19))
* **popup:** show compact site usage in the popup ([#2016](https://github.com/qixing-jk/all-api-hub/issues/2016)) ([a0f1ff1](https://github.com/qixing-jk/all-api-hub/commit/a0f1ff16131a2e086fa4e1803d7feceac6f946d1))
* **pricing:** decouple payment assets from metered units ([#2007](https://github.com/qixing-jk/all-api-hub/issues/2007)) ([8c337fa](https://github.com/qixing-jk/all-api-hub/commit/8c337fa5a470699f9a0d28a35b0905e89b135dec))
* **refable:** support Refable AI accounts and native keys ([#1970](https://github.com/qixing-jk/all-api-hub/issues/1970)) ([a3a0d71](https://github.com/qixing-jk/all-api-hub/commit/a3a0d717046f3506e0a71d2a00dcf1c4143dbe9e))
* share account key actions and model offers ([#1998](https://github.com/qixing-jk/all-api-hub/issues/1998)) ([7db2170](https://github.com/qixing-jk/all-api-hub/commit/7db21708dbf8a37889346fa30d68558a23834498))
* target product announcements by browser ([#1995](https://github.com/qixing-jk/all-api-hub/issues/1995)) ([2d5c89b](https://github.com/qixing-jk/all-api-hub/commit/2d5c89b49cf09be9c713b49bd8b0eb6046deffc5))
* **verification:** browse and select discovered models ([#2009](https://github.com/qixing-jk/all-api-hub/issues/2009)) ([cccabe2](https://github.com/qixing-jk/all-api-hub/commit/cccabe29d984cf555481f77478ed189d6672148a))
* **verification:** grade Q&A answers with the selected model ([#2008](https://github.com/qixing-jk/all-api-hub/issues/2008)) ([01485dd](https://github.com/qixing-jk/all-api-hub/commit/01485dd8bbbb4e74f9d7d288e6a7bd2cbd15d2b8))


### Bug Fixes

* **accounts:** scope key-list errors to sites that support scopes ([#2010](https://github.com/qixing-jk/all-api-hub/issues/2010)) ([34afca1](https://github.com/qixing-jk/all-api-hub/commit/34afca1d0f457eac842f9fcbd1b0caa499ea7d1f))
* **accounts:** show disabled check-in status ([#2015](https://github.com/qixing-jk/all-api-hub/issues/2015)) ([a8aa794](https://github.com/qixing-jk/all-api-hub/commit/a8aa79433479b744553c1f7fe007fafaf4747df0))
* **anyrouter:** restore check-in and account recovery ([#2004](https://github.com/qixing-jk/all-api-hub/issues/2004)) ([065005e](https://github.com/qixing-jk/all-api-hub/commit/065005e935906f9562dd4b1586b527c4b16fb124))
* **auth:** recover expired Sub2API sessions and classify 401s ([#2012](https://github.com/qixing-jk/all-api-hub/issues/2012)) ([e6a7eb1](https://github.com/qixing-jk/all-api-hub/commit/e6a7eb14ee6c31c2e732c2f9ff0c200e0b2db694))
* **auth:** restore Firefox browser session requests ([#1971](https://github.com/qixing-jk/all-api-hub/issues/1971)) ([3d923e1](https://github.com/qixing-jk/all-api-hub/commit/3d923e1c0408fb15b6f37acd76283feeebba550d))
* **auth:** scope OAuth identity claims to account deployments ([#1979](https://github.com/qixing-jk/all-api-hub/issues/1979)) ([5b65219](https://github.com/qixing-jk/all-api-hub/commit/5b6521929b79cac5eb5036b18387e90be3603810))
* **checkin:** restore Firefox native-page recovery dispatch ([#1987](https://github.com/qixing-jk/all-api-hub/issues/1987)) ([e7cd637](https://github.com/qixing-jk/all-api-hub/commit/e7cd637e0ad5195ba7b489770a95fb70baf33a6d))
* sanitize Pelican SVG previews ([#2003](https://github.com/qixing-jk/all-api-hub/issues/2003)) ([73cf777](https://github.com/qixing-jk/all-api-hub/commit/73cf777f9d4cb3f6a49ed59082f171a37ac3bd16))
* **ui:** align notice copy and actions across layouts ([#1966](https://github.com/qixing-jk/all-api-hub/issues/1966)) ([91e6f75](https://github.com/qixing-jk/all-api-hub/commit/91e6f75d6ff7f023c597fa3fd4380bdd07243ce2))


### Performance Improvements

* **ci:** reduce checkout and browser compatibility CI overhead ([#1989](https://github.com/qixing-jk/all-api-hub/issues/1989)) ([a739392](https://github.com/qixing-jk/all-api-hub/commit/a739392e74721e368fd13a95547ecc6686312bb5))
* **ci:** reduce required-check wall time ([#2001](https://github.com/qixing-jk/all-api-hub/issues/2001)) ([8fac31f](https://github.com/qixing-jk/all-api-hub/commit/8fac31fed4a8102a37548d76cf3a53908243a4cc))
* **test:** reduce fixture waits and CI scheduling overhead ([#1976](https://github.com/qixing-jk/all-api-hub/issues/1976)) ([03024ff](https://github.com/qixing-jk/all-api-hub/commit/03024ff200db2bc35271bdf92379753f77d0a8a6))

## [4.12.0](https://github.com/qixing-jk/all-api-hub/compare/v4.11.0...v4.12.0) (2026-11-28)


### Features

* **accounts:** preserve native balances and cashflow ([#1915](https://github.com/qixing-jk/all-api-hub/issues/1915)) ([d056e4b](https://github.com/qixing-jk/all-api-hub/commit/d056e4b32543f1df3fad8466564453f3c6d6474b))
* **accounts:** unblock New API setup without a token page ([#1945](https://github.com/qixing-jk/all-api-hub/issues/1945)) ([f7120eb](https://github.com/qixing-jk/all-api-hub/commit/f7120eb82f8710c32319a36deb29f4434bcd157f))
* **checkin:** add Linxi daily check-in support ([#1928](https://github.com/qixing-jk/all-api-hub/issues/1928)) ([c8f77a2](https://github.com/qixing-jk/all-api-hub/commit/c8f77a29a5cc126c03deaf211c2e7e33a4a504c1))
* **checkin:** discover native pages and support Flowbee check-in ([#1954](https://github.com/qixing-jk/all-api-hub/issues/1954)) ([1b4db58](https://github.com/qixing-jk/all-api-hub/commit/1b4db58315c40273a7fec3d8bf9f04afb7084ffb))
* **checkin:** preview descriptive feedback titles ([#1942](https://github.com/qixing-jk/all-api-hub/issues/1942)) ([0fca8d8](https://github.com/qixing-jk/all-api-hub/commit/0fca8d82203ad847e7b2c1a377619d55dd87295e))
* **checkin:** support ApiKey Casa daily check-in ([#1932](https://github.com/qixing-jk/all-api-hub/issues/1932)) ([32fe229](https://github.com/qixing-jk/all-api-hub/commit/32fe22928614bc620f507c136d5b99e9cb9ff3b3))
* **checkin:** support BizDecipher free daily gifts ([#1934](https://github.com/qixing-jk/all-api-hub/issues/1934)) ([7303a7c](https://github.com/qixing-jk/all-api-hub/commit/7303a7cd0b27aa776191579e8753c27fe2ca570f))
* **checkin:** support FreeGG daily allowance claims ([#1933](https://github.com/qixing-jk/all-api-hub/issues/1933)) ([137403e](https://github.com/qixing-jk/all-api-hub/commit/137403eef477625f343c068a0cc27de2a25a0f55))
* **checkin:** support Xingchi daily check-in ([#1935](https://github.com/qixing-jk/all-api-hub/issues/1935)) ([7887220](https://github.com/qixing-jk/all-api-hub/commit/788722016d6f2720051f5d41a5ad97036ca6c4a4))
* **credentials:** preserve source-aware balances and usage ([a4012c8](https://github.com/qixing-jk/all-api-hub/commit/a4012c8f0e1987768eaa37b7746e78279347e15c))
* expand browser-tab site pickers with favicons ([#1946](https://github.com/qixing-jk/all-api-hub/issues/1946)) ([f797bb0](https://github.com/qixing-jk/all-api-hub/commit/f797bb00a75f43814b9219c71163eb0b6d336baa))
* **finance:** add native usage reports and display preferences ([#1917](https://github.com/qixing-jk/all-api-hub/issues/1917)) ([1703749](https://github.com/qixing-jk/all-api-hub/commit/1703749206e9dd3a47a5b53607cb3660388f0bf5))
* **finance:** preserve native key budgets, prices and rewards ([#1911](https://github.com/qixing-jk/all-api-hub/issues/1911)) ([5acf84b](https://github.com/qixing-jk/all-api-hub/commit/5acf84b5c34334252fe9b8489b1fee4149a9dd11))
* **finance:** record native account observations and balance history ([#1916](https://github.com/qixing-jk/all-api-hub/issues/1916)) ([e2d035e](https://github.com/qixing-jk/all-api-hub/commit/e2d035e41e3cf1d3a59d382bddb2afde0f098761))
* **i18n:** add Russian locale ([#1964](https://github.com/qixing-jk/all-api-hub/issues/1964)) ([a02649d](https://github.com/qixing-jk/all-api-hub/commit/a02649d5fc15a8f14ba67b0789e23501269aa28c))
* **pmplan:** add account support and reset-card redemption ([#1959](https://github.com/qixing-jk/all-api-hub/issues/1959)) ([c029258](https://github.com/qixing-jk/all-api-hub/commit/c02925879e4c756754209a043383fd4aeeb86aaa))
* **shell-api:** support compatible Shell API accounts ([#1925](https://github.com/qixing-jk/all-api-hub/issues/1925)) ([39360d5](https://github.com/qixing-jk/all-api-hub/commit/39360d5c6454495d340e0666ef9f7f47661e203d))
* **sub2api:** support panel-proof sessions ([#1950](https://github.com/qixing-jk/all-api-hub/issues/1950)) ([f6a22a4](https://github.com/qixing-jk/all-api-hub/commit/f6a22a442aa8ccd8e6efb699f6f954fdb91a1ca2))
* **teamorouter:** add account and credential telemetry support ([#1963](https://github.com/qixing-jk/all-api-hub/issues/1963)) ([c5ad3f9](https://github.com/qixing-jk/all-api-hub/commit/c5ad3f9b25ad3127280bf91b73140ea76e7d7595))
* **ui:** unify relative and absolute time presentation ([#1962](https://github.com/qixing-jk/all-api-hub/issues/1962)) ([eb37ae1](https://github.com/qixing-jk/all-api-hub/commit/eb37ae12e3c902973f91330d3a52821ff7eb4834))


### Bug Fixes

* align financial summaries and stabilize scheduled E2E checks ([#1929](https://github.com/qixing-jk/all-api-hub/issues/1929)) ([1c1bd0c](https://github.com/qixing-jk/all-api-hub/commit/1c1bd0cb23e8421ebc90d5753f848027b5dfee08))
* **checkin:** align verification reminders with challenge progress ([#1957](https://github.com/qixing-jk/all-api-hub/issues/1957)) ([430f466](https://github.com/qixing-jk/all-api-hub/commit/430f46609e08c165e7b485d460a52b55c4ca671a))
* **checkin:** discover Linxi by protocol across Sub2API sites ([#1951](https://github.com/qixing-jk/all-api-hub/issues/1951)) ([b4b52d8](https://github.com/qixing-jk/all-api-hub/commit/b4b52d8eebd4cce57a0b42c6a84754a262527006))
* **checkin:** resolve Facai's check-in page and improve discovery ([#1956](https://github.com/qixing-jk/all-api-hub/issues/1956)) ([168624c](https://github.com/qixing-jk/all-api-hub/commit/168624c75b5febfa2e41b5e472b8f8ca5cdc813c))
* **ci:** prevent incomplete shard runs and reduce E2E overhead ([#1960](https://github.com/qixing-jk/all-api-hub/issues/1960)) ([fb66c34](https://github.com/qixing-jk/all-api-hub/commit/fb66c34006e76f262b867190295967c6f0b1690b))
* improve account and WebDAV reliability and analytics accuracy ([#1955](https://github.com/qixing-jk/all-api-hub/issues/1955)) ([7dce5bd](https://github.com/qixing-jk/all-api-hub/commit/7dce5bd68a427fed5640452398004cf77177e3e6))


### Performance Improvements

* **extension:** reduce background startup work and fix Firefox AMO packaging ([#1918](https://github.com/qixing-jk/all-api-hub/issues/1918)) ([c058947](https://github.com/qixing-jk/all-api-hub/commit/c058947641ee4c3e3c2d2d5efcc2a31128c8a714))

## [4.11.0](https://github.com/qixing-jk/all-api-hub/compare/v4.10.1...v4.11.0) (2026-11-20)


### Features

* **checkin:** add Xingya claims and New API session fallback ([#1881](https://github.com/qixing-jk/all-api-hub/issues/1881)) ([e19d6d1](https://github.com/qixing-jk/all-api-hub/commit/e19d6d15eb419e78809dc04c1dd6da0d17c927cb))
* **checkin:** share endpoint metadata and localize method sources ([#1883](https://github.com/qixing-jk/all-api-hub/issues/1883)) ([20d7837](https://github.com/qixing-jk/all-api-hub/commit/20d783705d14c5526056fefbaf1ff6b607c1dc21))
* **verification:** stream results in a responsive test workspace ([#1876](https://github.com/qixing-jk/all-api-hub/issues/1876)) ([65ae160](https://github.com/qixing-jk/all-api-hub/commit/65ae1609a6cbbd5c3bac2a3c662444b2e01866e9))


### Bug Fixes

* **checkin:** confirm outcomes within account and day boundaries ([#1888](https://github.com/qixing-jk/all-api-hub/issues/1888)) ([510d14e](https://github.com/qixing-jk/all-api-hub/commit/510d14e7a2c796d50a330ae2c66df6315cc58bd8))
* clarify check-in reports and simplify contextual feedback ([#1886](https://github.com/qixing-jk/all-api-hub/issues/1886)) ([3896b25](https://github.com/qixing-jk/all-api-hub/commit/3896b25e2cd756648e1c07327a6849c000ce3cde))
* **e2e:** retry transient Safari screen capture failures ([#1899](https://github.com/qixing-jk/all-api-hub/issues/1899)) ([6126068](https://github.com/qixing-jk/all-api-hub/commit/612606832c93af5b3b4ae3cc4b455742acfedc90))
* **new-api:** bind session verification to an existing channel ([#1901](https://github.com/qixing-jk/all-api-hub/issues/1901)) ([ce9b664](https://github.com/qixing-jk/all-api-hub/commit/ce9b6646b9cabf15ae97d59f444c8378534e3260))
* preserve verification focus and stabilize browser compatibility checks ([#1884](https://github.com/qixing-jk/all-api-hub/issues/1884)) ([17830de](https://github.com/qixing-jk/all-api-hub/commit/17830de3474e3f0100f23b31943314c1c043539c))
* recognize Firefox notification grants and organize contributor guides ([#1894](https://github.com/qixing-jk/all-api-hub/issues/1894)) ([5c4101d](https://github.com/qixing-jk/all-api-hub/commit/5c4101d93143df6b3b112ccd819a29f3f4ada78c))
* **updates:** retry changelog reminders after notes are published ([#1870](https://github.com/qixing-jk/all-api-hub/issues/1870)) ([6dca549](https://github.com/qixing-jk/all-api-hub/commit/6dca5496b495f74c33186cecb1d885a617864157))


### Performance Improvements

* reduce extension loading footprint and preserve dialog recovery ([#1878](https://github.com/qixing-jk/all-api-hub/issues/1878)) ([145ca3a](https://github.com/qixing-jk/all-api-hub/commit/145ca3a01a621021234fd3c9551a692475bcf926))

## [4.10.1](https://github.com/qixing-jk/all-api-hub/compare/v4.10.0...v4.10.1) (2026-11-11)


### Bug Fixes

* **release:** keep Firefox scripts within AMO file limits ([#1865](https://github.com/qixing-jk/all-api-hub/issues/1865)) ([48adfa0](https://github.com/qixing-jk/all-api-hub/commit/48adfa073162d85dd4a7527bb69f6418710ab0f4))

## [4.10.0](https://github.com/qixing-jk/all-api-hub/compare/v4.9.0...v4.10.0) (2026-11-11)


### Features

* **accounts:** verify Cookies and recover AnyRouter login ([#1839](https://github.com/qixing-jk/all-api-hub/issues/1839)) ([b586a36](https://github.com/qixing-jk/all-api-hub/commit/b586a36f560151076eeff5dab125b8e6b3761ab6))
* **balance-history:** streamline filters and trend charts ([#1838](https://github.com/qixing-jk/all-api-hub/issues/1838)) ([c15993a](https://github.com/qixing-jk/all-api-hub/commit/c15993a5f40de2a0ec4e96c3ff2725db34951cee))
* **dev:** persist browser data and organize cleanup tools ([#1836](https://github.com/qixing-jk/all-api-hub/issues/1836)) ([fc9ca64](https://github.com/qixing-jk/all-api-hub/commit/fc9ca64bc3dfff18cc9112812ca65059578a129d))
* expand CC Switch provider export targets ([#1828](https://github.com/qixing-jk/all-api-hub/issues/1828)) ([c4c20d2](https://github.com/qixing-jk/all-api-hub/commit/c4c20d2a17f4c5547e88adc3fff3e672fa179c44))
* **sub2api:** recover login and retain renewable tokens ([#1852](https://github.com/qixing-jk/all-api-hub/issues/1852)) ([1c17f28](https://github.com/qixing-jk/all-api-hub/commit/1c17f28f9cc19292ef1cba1a86f0e0e8d13db542))
* **ui:** add quick dialog fade transitions ([#1834](https://github.com/qixing-jk/all-api-hub/issues/1834)) ([adbd219](https://github.com/qixing-jk/all-api-hub/commit/adbd21980a0941128ea9b9985515698cd2f6b7e6))
* **verification:** add planned needle-in-haystack tests ([#1845](https://github.com/qixing-jk/all-api-hub/issues/1845)) ([2593b39](https://github.com/qixing-jk/all-api-hub/commit/2593b399a2e47a196aa753c9862fecaed60045bd))
* **verification:** add Q&A tests and clarify test panels ([#1856](https://github.com/qixing-jk/all-api-hub/issues/1856)) ([1740dca](https://github.com/qixing-jk/all-api-hub/commit/1740dca289904efd158f0aa8e2b7eecdb04ff188))
* **verification:** add resumable model context capacity probes ([#1833](https://github.com/qixing-jk/all-api-hub/issues/1833)) ([2c8e4af](https://github.com/qixing-jk/all-api-hub/commit/2c8e4afdda00b69bdbf66365b420559f181f26f3))
* **verification:** unify API and CLI testing and redesign the workspace ([#1843](https://github.com/qixing-jk/all-api-hub/issues/1843)) ([f929526](https://github.com/qixing-jk/all-api-hub/commit/f9295263e1c73fa5b2c544c8c5dc5e54c63ef15e))


### Bug Fixes

* **accounts:** preserve credential failure guidance during recovery ([#1851](https://github.com/qixing-jk/all-api-hub/issues/1851)) ([7d55a1d](https://github.com/qixing-jk/all-api-hub/commit/7d55a1d875bf10c50fcf38acf9b032a254a5bb79))
* confirm AgentRouter password check-ins and report WAF challenges ([#1850](https://github.com/qixing-jk/all-api-hub/issues/1850)) ([3809fa3](https://github.com/qixing-jk/all-api-hub/commit/3809fa326df7153da4875cb5436327418cddf4df))
* coordinate concurrent check-ins and stabilize browser tests ([#1844](https://github.com/qixing-jk/all-api-hub/issues/1844)) ([69f8187](https://github.com/qixing-jk/all-api-hub/commit/69f81879a0c8a75158c78b531df0cdbd6fb60c9b))
* **dev:** keep browser opening manual in no-browser mode ([#1864](https://github.com/qixing-jk/all-api-hub/issues/1864)) ([0e5a5df](https://github.com/qixing-jk/all-api-hub/commit/0e5a5dfb5530252245e59442880ad64aedda2ccd))
* **kimi:** correct console balance and consumption units ([#1860](https://github.com/qixing-jk/all-api-hub/issues/1860)) ([46e3821](https://github.com/qixing-jk/all-api-hub/commit/46e382199c6132d872419e59ea8fa72c60323d07))
* **magpie:** prevent HTTP management 403 errors ([#1846](https://github.com/qixing-jk/all-api-hub/issues/1846)) ([f732fd5](https://github.com/qixing-jk/all-api-hub/commit/f732fd5f240eb91a4831db7d9f568ba365253e37))
* preserve login outcomes through website verification ([#1862](https://github.com/qixing-jk/all-api-hub/issues/1862)) ([af38290](https://github.com/qixing-jk/all-api-hub/commit/af38290894f34722818f4ec1d64d84dc404355cb))
* preserve WAF failures across shared API requests ([#1861](https://github.com/qixing-jk/all-api-hub/issues/1861)) ([e8c8dad](https://github.com/qixing-jk/all-api-hub/commit/e8c8dad6dcc07841c7bd954de45333dd46205e61))
* restore shadow-root tooltips and upgrade CI tooling ([#1849](https://github.com/qixing-jk/all-api-hub/issues/1849)) ([3e5f40d](https://github.com/qixing-jk/all-api-hub/commit/3e5f40dc8f4e201eeba82327bf3e31596b5005db))
* **ui:** flatten credential and account key lists ([#1847](https://github.com/qixing-jk/all-api-hub/issues/1847)) ([55080ad](https://github.com/qixing-jk/all-api-hub/commit/55080ada34d88406036b1924725516cdde393eb9))
* **verification:** recognize provider context overflow across HTTP and SSE ([#1848](https://github.com/qixing-jk/all-api-hub/issues/1848)) ([d1bb127](https://github.com/qixing-jk/all-api-hub/commit/d1bb12718107f481329cd5a7c3d37137e8f9955a))


### Performance Improvements

* **model-list:** reduce repeated work in large catalogs ([#1858](https://github.com/qixing-jk/all-api-hub/issues/1858)) ([526b095](https://github.com/qixing-jk/all-api-hub/commit/526b0953bfc8560417efca8e4100ba3736362e99))

## [4.9.0](https://github.com/qixing-jk/all-api-hub/compare/v4.8.0...v4.9.0) (2026-11-05)


### Features

* **aimlapi:** add account onboarding, native keys and structured pricing ([#1803](https://github.com/qixing-jk/all-api-hub/issues/1803)) ([a5493e9](https://github.com/qixing-jk/all-api-hub/commit/a5493e91fb45ce71003ff451974a31e8e5642091))
* **checkin:** include saved refresh diagnostics in feedback ([#1808](https://github.com/qixing-jk/all-api-hub/issues/1808)) ([50950fa](https://github.com/qixing-jk/all-api-hub/commit/50950fa2a8e31faca0a76e27ace2a4bf39d0f105))
* **checkin:** support Bai API daily check-in ([#1814](https://github.com/qixing-jk/all-api-hub/issues/1814)) ([5bf6182](https://github.com/qixing-jk/all-api-hub/commit/5bf618247164bc3c6bbc53d98f4e1c3681e66b93))
* **model-list:** compare account group offers independently ([#1819](https://github.com/qixing-jk/all-api-hub/issues/1819)) ([b511cee](https://github.com/qixing-jk/all-api-hub/commit/b511ceee93e678cdcbadf9849d687438ab373815))
* **nanogpt:** add accounts, model catalog and native key management ([#1813](https://github.com/qixing-jk/all-api-hub/issues/1813)) ([c8adaec](https://github.com/qixing-jk/all-api-hub/commit/c8adaecf7f16b8d6ba45031e42769c67bf6a7adc))
* **pricing:** extend shared price presentation, key editors and live acceptance ([#1800](https://github.com/qixing-jk/all-api-hub/issues/1800)) ([34fdd0a](https://github.com/qixing-jk/all-api-hub/commit/34fdd0ac0c87597045dbcc645df70e954631bcfb))
* **transport:** share site request budgets and 429 cooldowns ([#1815](https://github.com/qixing-jk/all-api-hub/issues/1815)) ([81761a4](https://github.com/qixing-jk/all-api-hub/commit/81761a46f53d3fb99c01fe02b6b2b8f895901bf1))
* **ui:** show model fetch status and recovery inside selectors ([#1820](https://github.com/qixing-jk/all-api-hub/issues/1820)) ([44123fe](https://github.com/qixing-jk/all-api-hub/commit/44123feb11cddb4d8562d491fbd88f376f295228))


### Bug Fixes

* **checkin:** guard Sub2API retries after authentication recovery ([#1816](https://github.com/qixing-jk/all-api-hub/issues/1816)) ([b594caf](https://github.com/qixing-jk/all-api-hub/commit/b594cafd63283ec642ab6297f4eb524e250d46ba))
* **checkin:** preserve feedback when reports exceed URL limits ([#1806](https://github.com/qixing-jk/all-api-hub/issues/1806)) ([a13da96](https://github.com/qixing-jk/all-api-hub/commit/a13da96b2ebf0d5d43fc615bbd9b3861ac6186f6))
* **checkin:** recover stale methods across selection modes ([#1807](https://github.com/qixing-jk/all-api-hub/issues/1807)) ([fb5e4cc](https://github.com/qixing-jk/all-api-hub/commit/fb5e4ccef09e64feda8a575912fd5566e9400ef5))
* **deps:** restore React 19 list compatibility and stabilize CI tests ([#1826](https://github.com/qixing-jk/all-api-hub/issues/1826)) ([3bbdb4f](https://github.com/qixing-jk/all-api-hub/commit/3bbdb4f2299d784e7dcacb4862683799b87724ca))
* **e2e:** repair compatibility browser setup and Safari settings activation ([#1827](https://github.com/qixing-jk/all-api-hub/issues/1827)) ([171aadd](https://github.com/qixing-jk/all-api-hub/commit/171aaddb7bac86298fc69a09fe48b272d6203bd5))
* **ui:** simplify update log and correct star invitation state ([#1809](https://github.com/qixing-jk/all-api-hub/issues/1809)) ([ce6c42a](https://github.com/qixing-jk/all-api-hub/commit/ce6c42a1f5a8c2bcaa591e64e32de5e03f8c49f8))


### Performance Improvements

* **ci:** cut runner work across the PR and release pipelines ([#1817](https://github.com/qixing-jk/all-api-hub/issues/1817)) ([6f6f611](https://github.com/qixing-jk/all-api-hub/commit/6f6f6116691c4619e812de9c003281dbaadf87eb))
* **ci:** reduce repeated test work and keep E2E reruns complete ([#1822](https://github.com/qixing-jk/all-api-hub/issues/1822)) ([037c8b7](https://github.com/qixing-jk/all-api-hub/commit/037c8b7870b44b2310b557e4856592afd852ba06))

## [4.8.0](https://github.com/qixing-jk/all-api-hub/compare/v4.7.0...v4.8.0) (2026-11-01)


### Features

* **novita:** add account onboarding and native key management ([#1775](https://github.com/qixing-jk/all-api-hub/issues/1775)) ([ac407cb](https://github.com/qixing-jk/all-api-hub/commit/ac407cb13df385183a57c949562d0df48c049478))


### Bug Fixes

* **accounts:** recover missing tokens and resolve credential pages ([#1779](https://github.com/qixing-jk/all-api-hub/issues/1779)) ([4078b27](https://github.com/qixing-jk/all-api-hub/commit/4078b271c5c25452797903120dea3addd9eced1e))
* **ci:** upgrade Playwright and stabilize E2E fixtures ([#1794](https://github.com/qixing-jk/all-api-hub/issues/1794)) ([a3764f4](https://github.com/qixing-jk/all-api-hub/commit/a3764f43af5252a8c1db83fa14467c1030685739))
* **e2e:** restore textarea resizing and stabilize browser compatibility checks ([#1771](https://github.com/qixing-jk/all-api-hub/issues/1771)) ([7f4881f](https://github.com/qixing-jk/all-api-hub/commit/7f4881f53c7e677a1f4fb500a66c9a7f07f8f94d))
* **key-management:** show credential details and match hints before selection ([#1773](https://github.com/qixing-jk/all-api-hub/issues/1773)) ([ad3f43d](https://github.com/qixing-jk/all-api-hub/commit/ad3f43df65433b6c26f5dc88d1af771c83b3f588))
* **web-ai-api-check:** avoid false prompts from URLs and UUIDs ([#1782](https://github.com/qixing-jk/all-api-hub/issues/1782)) ([0bbe222](https://github.com/qixing-jk/all-api-hub/commit/0bbe222454e02d2e5777b6c248e90a72c71883c8))

## [4.7.0](https://github.com/qixing-jk/all-api-hub/compare/v4.6.0...v4.7.0) (2026-10-26)


### Features

* **accounts:** adapt Vercel AI Gateway as an account site ([#1768](https://github.com/qixing-jk/all-api-hub/issues/1768)) ([d555608](https://github.com/qixing-jk/all-api-hub/commit/d55560808ee2bcb8775ee6d4555735a858955d9c))
* **accounts:** add Daya API account integration ([#1735](https://github.com/qixing-jk/all-api-hub/issues/1735)) ([06dbdaf](https://github.com/qixing-jk/all-api-hub/commit/06dbdaf22e62ada629f9d862f5870d5f72948369))
* **accounts:** add PM-API integration and verification-aware check-in ([#1759](https://github.com/qixing-jk/all-api-hub/issues/1759)) ([824ba35](https://github.com/qixing-jk/all-api-hub/commit/824ba353b973eae6ef6ede8b91523a6dc0765714))
* **accounts:** add Requesty account integration ([#1757](https://github.com/qixing-jk/all-api-hub/issues/1757)) ([63f11c0](https://github.com/qixing-jk/all-api-hub/commit/63f11c08f42775b1d82c9bccdfed7c1942bb8c31))
* **accounts:** improve the add and edit account UI ([#1738](https://github.com/qixing-jk/all-api-hub/issues/1738)) ([0ccf4a6](https://github.com/qixing-jk/all-api-hub/commit/0ccf4a6d201c434dc397eb1b864d88fa8da65e34))
* **checkin:** support deployment-specific check-in routes ([#1754](https://github.com/qixing-jk/all-api-hub/issues/1754)) ([f1b7e79](https://github.com/qixing-jk/all-api-hub/commit/f1b7e79fb2107762e8f2f72c2dd860ce0e5f4781))
* **release:** self-updating Chromium CRX channel for GitHub releases ([#1761](https://github.com/qixing-jk/all-api-hub/issues/1761)) ([c069fcc](https://github.com/qixing-jk/all-api-hub/commit/c069fccab474a5541f71f9edec3751edb712391e))
* **safari:** support isolated Cookie account requests ([#1744](https://github.com/qixing-jk/all-api-hub/issues/1744)) ([eb422e9](https://github.com/qixing-jk/all-api-hub/commit/eb422e9ba4275bc6c3bad9032e3274b1d1a97feb))
* **tooling:** brand CDP debug windows and reclaim debug profiles ([#1762](https://github.com/qixing-jk/all-api-hub/issues/1762)) ([8fc1569](https://github.com/qixing-jk/all-api-hub/commit/8fc15693503616e8ec9caa9e858e813cb422f222))
* **verification:** add a drawing test and editable probe prompts to every verification entry point ([#1758](https://github.com/qixing-jk/all-api-hub/issues/1758)) ([c346c7b](https://github.com/qixing-jk/all-api-hub/commit/c346c7be5d262333fd9a9133f0a2d3db575db3bd))
* **verification:** add CLI request simulation profiles ([#1750](https://github.com/qixing-jk/all-api-hub/issues/1750)) ([fa8a675](https://github.com/qixing-jk/all-api-hub/commit/fa8a675922f8aebd63e7bbf8d4b709818376b41f))
* **verification:** support image, video, embedding, rerank, and decision model verification ([#1741](https://github.com/qixing-jk/all-api-hub/issues/1741)) ([cbe9c97](https://github.com/qixing-jk/all-api-hub/commit/cbe9c9729d4b39b1c401c1fbd3060326d38dc637))
* **web-ai-api-check:** add website rules and improve selection detection ([#1751](https://github.com/qixing-jk/all-api-hub/issues/1751)) ([6ae5cbf](https://github.com/qixing-jk/all-api-hub/commit/6ae5cbf37de793706dc819d96dced3c5eae3e828))


### Bug Fixes

* **accounts:** improve refresh and provider presentation ([#1733](https://github.com/qixing-jk/all-api-hub/issues/1733)) ([0bb6a74](https://github.com/qixing-jk/all-api-hub/commit/0bb6a749fa045cd472112fedef8cbc45c480e6f9))
* **ci:** upload coverage when tests fail ([#1763](https://github.com/qixing-jk/all-api-hub/issues/1763)) ([3c2bf79](https://github.com/qixing-jk/all-api-hub/commit/3c2bf797edfa605f6f55aa5aad0000efa44bda7c))
* **credential-export:** default provider names to the site and key ([#1760](https://github.com/qixing-jk/all-api-hub/issues/1760)) ([ca21bea](https://github.com/qixing-jk/all-api-hub/commit/ca21bea86d5f90cdc18caa0f7d3e3dc5549db87f))
* **e2e:** stabilize login tests after private access changes ([#1765](https://github.com/qixing-jk/all-api-hub/issues/1765)) ([91ebb36](https://github.com/qixing-jk/all-api-hub/commit/91ebb36b662bbac3bec21b53f35861e74db984e8))
* **navigation:** unify target reveal and respect reduced motion ([#1745](https://github.com/qixing-jk/all-api-hub/issues/1745)) ([d577989](https://github.com/qixing-jk/all-api-hub/commit/d577989676f6cae6c9820351afa77832504a00a4))
* **safari:** improve WebExtension compatibility ([#1747](https://github.com/qixing-jk/all-api-hub/issues/1747)) ([5a8a09d](https://github.com/qixing-jk/all-api-hub/commit/5a8a09dc205ff8c9b7a56f3865d85a65bd2b4bae))
* **ui:** respect tooltip theme settings and standardize help icons ([#1756](https://github.com/qixing-jk/all-api-hub/issues/1756)) ([bbf6ef0](https://github.com/qixing-jk/all-api-hub/commit/bbf6ef00156e7b9f5584a4eb846ceb22105b1931))
* **web-ai-api-check:** responsive verification modal layout and embedded model actions ([#1767](https://github.com/qixing-jk/all-api-hub/issues/1767)) ([8565549](https://github.com/qixing-jk/all-api-hub/commit/85655491452758b9706f22c2c67c4b41a18fc51f))

## [4.6.0](https://github.com/qixing-jk/all-api-hub/compare/v4.5.0...v4.6.0) (2026-10-20)


### Features

* **account-login:** add password login for AgentRouter check-in ([#1724](https://github.com/qixing-jk/all-api-hub/issues/1724)) ([0955343](https://github.com/qixing-jk/all-api-hub/commit/0955343b80fd325b4d3d9fba55cf13c2335bc015))
* **accounts:** add RelayFor account integration ([#1732](https://github.com/qixing-jk/all-api-hub/issues/1732)) ([ae0a3d2](https://github.com/qixing-jk/all-api-hub/commit/ae0a3d20621f17cc4ec5940adf48f92836c2d890))
* **checkin:** support NexaVlinks daily check-in and fix Sub2API key creation ([#1722](https://github.com/qixing-jk/all-api-hub/issues/1722)) ([77c50fc](https://github.com/qixing-jk/all-api-hub/commit/77c50fc2b99af8471b6208591542138605791ec5))
* **emrank:** support accounts, native Token pricing, keys and check-in ([#1729](https://github.com/qixing-jk/all-api-hub/issues/1729)) ([4484bfd](https://github.com/qixing-jk/all-api-hub/commit/4484bfd900eb9f191717695079d2b771caa49f32))
* **sponsors:** support cloud-controlled logos and forward-compatible catalog parsing ([#1730](https://github.com/qixing-jk/all-api-hub/issues/1730)) ([3a5afd8](https://github.com/qixing-jk/all-api-hub/commit/3a5afd85d9ed0eb6c829f22eb4d1dce11e45aee5))
* **updates:** check releases using each distribution channel ([#1715](https://github.com/qixing-jk/all-api-hub/issues/1715)) ([37fd99f](https://github.com/qixing-jk/all-api-hub/commit/37fd99f4ad59c891b29295d3b0d21fafccd3785d))


### Bug Fixes

* **account-login:** stabilize native login and browser compatibility checks ([#1725](https://github.com/qixing-jk/all-api-hub/issues/1725)) ([5a791ae](https://github.com/qixing-jk/all-api-hub/commit/5a791aec12736e11b21e98ca4cd01e5a5bdca5a6))
* **accounts:** separate native allowances from monetary balances ([#1731](https://github.com/qixing-jk/all-api-hub/issues/1731)) ([c75894c](https://github.com/qixing-jk/all-api-hub/commit/c75894ca5c9ecf11a4534b6597a36886e046efc6))
* **checkin:** keep AgentRouter OAuth windows in background ([#1721](https://github.com/qixing-jk/all-api-hub/issues/1721)) ([a67e8ed](https://github.com/qixing-jk/all-api-hub/commit/a67e8edbfe5184b98b75f3fe2eff0a85b6a9a73d))
* **ci:** pass Node version with shared E2E artifacts ([#1727](https://github.com/qixing-jk/all-api-hub/issues/1727)) ([528ec79](https://github.com/qixing-jk/all-api-hub/commit/528ec792cfcb14a611827007fec8ef99181b4e75))
* **ide:** keep search scope inside each worktree ([b5e1a44](https://github.com/qixing-jk/all-api-hub/commit/b5e1a4469d137e6449c41e9299e093cadb4945b6))
* **overview:** show automation execution outcomes consistently ([#1728](https://github.com/qixing-jk/all-api-hub/issues/1728)) ([f656475](https://github.com/qixing-jk/all-api-hub/commit/f656475aa0a6356902ebe37aea9340cc06305f4c))
* **updates:** reserve automatic changelog dialogs for options ([#1720](https://github.com/qixing-jk/all-api-hub/issues/1720)) ([669a4c2](https://github.com/qixing-jk/all-api-hub/commit/669a4c26d3123afe016342d4aafbb42bce6b68ee))
* **usage-history:** synchronize history after account refreshes ([#1726](https://github.com/qixing-jk/all-api-hub/issues/1726)) ([29fadb2](https://github.com/qixing-jk/all-api-hub/commit/29fadb2b9bb453b22c5b1fa0f088cff3c22af429))

## [4.5.0](https://github.com/qixing-jk/all-api-hub/compare/v4.4.0...v4.5.0) (2026-10-16)


### Features

* **accounts:** add FoxCode account integration ([#1682](https://github.com/qixing-jk/all-api-hub/issues/1682)) ([df4e53e](https://github.com/qixing-jk/all-api-hub/commit/df4e53e217ee2109fc58961dde0a4f5e15500426))
* **accounts:** support Dahl inference accounts and native key workflows ([#1677](https://github.com/qixing-jk/all-api-hub/issues/1677)) ([de34111](https://github.com/qixing-jk/all-api-hub/commit/de3411186b18a985d10c5d8ada937ea7c996ce5d))
* **accounts:** support Krill AI and align catalog popularity order ([#1700](https://github.com/qixing-jk/all-api-hub/issues/1700)) ([13923cd](https://github.com/qixing-jk/all-api-hub/commit/13923cd3400dd86304cf7077a83c60f56f1761f0))
* **accounts:** support Xiaoen AI console, check-in and account messages ([#1694](https://github.com/qixing-jk/all-api-hub/issues/1694)) ([c4b2b08](https://github.com/qixing-jk/all-api-hub/commit/c4b2b08a4d16de70dbe86e89c4482051b9c7af5c))
* add Turnstile verification reminders and consistent page notices ([#1706](https://github.com/qixing-jk/all-api-hub/issues/1706)) ([b2918db](https://github.com/qixing-jk/all-api-hub/commit/b2918dbed98b98ac108dc37f03fc77d98e4a5a23))
* **checkin:** support Clawhud daily check-in ([#1676](https://github.com/qixing-jk/all-api-hub/issues/1676)) ([4f24056](https://github.com/qixing-jk/all-api-hub/commit/4f24056b4bcb031dfe5c6e924d6f4d9b13b7774d))
* **checkin:** support DaiGua ordinary daily check-in ([#1693](https://github.com/qixing-jk/all-api-hub/issues/1693)) ([c0a9f6a](https://github.com/qixing-jk/all-api-hub/commit/c0a9f6a46cbc0b6bd7e2f61fe867a078a9f54b85))
* **checkin:** support FreeAPI daily check-in ([#1713](https://github.com/qixing-jk/all-api-hub/issues/1713)) ([2910405](https://github.com/qixing-jk/all-api-hub/commit/291040590fc9250b0c6983fb9e870dad257bfcaa))
* **checkin:** support Sidrune and standardize public catalogs ([#1699](https://github.com/qixing-jk/all-api-hub/issues/1699)) ([398179a](https://github.com/qixing-jk/all-api-hub/commit/398179a68f21a60954c8f3db87d080f025fcaaa3))
* **keys:** unify account key completion and scoped repairs ([#1702](https://github.com/qixing-jk/all-api-hub/issues/1702)) ([ed963eb](https://github.com/qixing-jk/all-api-hub/commit/ed963ebda75c532debf27a36dfb9683a952f9e29))
* **managed-sites:** support multi-key imports and reduce key lookup requests ([#1697](https://github.com/qixing-jk/all-api-hub/issues/1697)) ([390da4a](https://github.com/qixing-jk/all-api-hub/commit/390da4aeaef261dbc030507073dcd4bca2d3293c))
* **popup:** make the detected-site badge filter the account list ([#1680](https://github.com/qixing-jk/all-api-hub/issues/1680)) ([005ef61](https://github.com/qixing-jk/all-api-hub/commit/005ef6132e80b70247594dc962f15e9d330c2c58))
* **popup:** unify tab empty states, onboarding guidance, and sponsor exposure ([#1701](https://github.com/qixing-jk/all-api-hub/issues/1701)) ([6bc9aa0](https://github.com/qixing-jk/all-api-hub/commit/6bc9aa075126e5316cc3c86540fa2ee8919b1f9a))
* **tooling:** add reusable visual evidence capture and comparison ([#1707](https://github.com/qixing-jk/all-api-hub/issues/1707)) ([187d015](https://github.com/qixing-jk/all-api-hub/commit/187d01554414ff0e6e1663738b3c6f23cb4e4e22))
* **tooling:** unify Android extension debugging and hot updates ([#1696](https://github.com/qixing-jk/all-api-hub/issues/1696)) ([6bae18c](https://github.com/qixing-jk/all-api-hub/commit/6bae18ccc15b0660998fb0e3ae698665fa9b4539))


### Bug Fixes

* **accounts:** generalize browser session detection across protocols ([#1683](https://github.com/qixing-jk/all-api-hub/issues/1683)) ([e5fc057](https://github.com/qixing-jk/all-api-hub/commit/e5fc05730c8865dca022a4d37c80840a8201e9e2))
* **checkin:** detect captcha and improve verification handoff ([#1712](https://github.com/qixing-jk/all-api-hub/issues/1712)) ([cdea9b5](https://github.com/qixing-jk/all-api-hub/commit/cdea9b54eae7f729120fc02b3510235d7380a0ad))
* **checkin:** prevent repeated runs after storage write failures ([#1685](https://github.com/qixing-jk/all-api-hub/issues/1685)) ([94b1a20](https://github.com/qixing-jk/all-api-hub/commit/94b1a20fb561d49609f1fd67391f0954f8d07ff9))
* **firefox:** correct popup sizing and add native extension smoke coverage ([#1708](https://github.com/qixing-jk/all-api-hub/issues/1708)) ([5437c4f](https://github.com/qixing-jk/all-api-hub/commit/5437c4fcfa7c5ec5f671e7cc8475392c52247d1f))
* **permissions:** restore Firefox bulk grants and order optional permissions ([#1709](https://github.com/qixing-jk/all-api-hub/issues/1709)) ([0582911](https://github.com/qixing-jk/all-api-hub/commit/05829115b1a81f5079b5fab407c4739218df079d))
* **popup:** prevent collapsed mobile extension surfaces ([#1684](https://github.com/qixing-jk/all-api-hub/issues/1684)) ([acf5200](https://github.com/qixing-jk/all-api-hub/commit/acf5200ec4d648bec05ddd4ed38ad631f3db82cb))
* **settings:** save managed-site configuration before checking connections ([#1673](https://github.com/qixing-jk/all-api-hub/issues/1673)) ([220dceb](https://github.com/qixing-jk/all-api-hub/commit/220dceb9c7d81fc569964cd804f8144b0942f81d))
* **sponsors:** prepare popup setup in an optional side panel ([#1704](https://github.com/qixing-jk/all-api-hub/issues/1704)) ([f4badcd](https://github.com/qixing-jk/all-api-hub/commit/f4badcd2f63272a8adf9b8e10d59d92bb9fdece3))


### Performance Improvements

* **keys:** streamline native workflows and announcement discovery ([#1681](https://github.com/qixing-jk/all-api-hub/issues/1681)) ([59ffc1c](https://github.com/qixing-jk/all-api-hub/commit/59ffc1cb41c64dc199723a936e7ec1e046ffadd2))
* **managed-sites:** speed up batch imports and key verification ([#1692](https://github.com/qixing-jk/all-api-hub/issues/1692)) ([87b397c](https://github.com/qixing-jk/all-api-hub/commit/87b397c8f75dc81a8dbfae746d3ca2d2c7ba38a3))

## [4.4.0](https://github.com/qixing-jk/all-api-hub/compare/v4.3.0...v4.4.0) (2026-10-10)


### Features

* **checkin:** add Hiyo Free support and organize integration guidance ([#1668](https://github.com/qixing-jk/all-api-hub/issues/1668)) ([4679890](https://github.com/qixing-jk/all-api-hub/commit/46798905834dfd9e4e719afd63ce25833d559caa))
* **cubence:** add site support ([#1671](https://github.com/qixing-jk/all-api-hub/issues/1671)) ([8436c96](https://github.com/qixing-jk/all-api-hub/commit/8436c96ee4b563187879dc3d45d1cf38ca5cd32d))
* **keys:** support interactive default and group provisioning ([#1609](https://github.com/qixing-jk/all-api-hub/issues/1609)) ([b7496fd](https://github.com/qixing-jk/all-api-hub/commit/b7496fde0b185dd81ba06db1ef55f5c785d11f71))
* **laozhang:** add console account, key and announcement support ([#1615](https://github.com/qixing-jk/all-api-hub/issues/1615)) ([ff94a78](https://github.com/qixing-jk/all-api-hub/commit/ff94a788f61a5c17f4bb928a13b0f78fefdaa667))
* **magpie:** add gateway management and multi-key editing ([#1661](https://github.com/qixing-jk/all-api-hub/issues/1661)) ([d96f447](https://github.com/qixing-jk/all-api-hub/commit/d96f4475f563d8e66e8ad6714ab453e460a5462d))
* **model-sync:** support persistent channel exclusions ([#1657](https://github.com/qixing-jk/all-api-hub/issues/1657)) ([e574014](https://github.com/qixing-jk/all-api-hub/commit/e574014756a44161992ccac4f5e8b3a73c5e15d2))
* **site-announcements:** merge page filters into an announcement overview card ([#1620](https://github.com/qixing-jk/all-api-hub/issues/1620)) ([7259a59](https://github.com/qixing-jk/all-api-hub/commit/7259a59b83b5a2e9aafef5b65c9e67d426fe65fa))


### Bug Fixes

* **accounts:** isolate cookie requests and unblock key creation ([#1669](https://github.com/qixing-jk/all-api-hub/issues/1669)) ([b29d702](https://github.com/qixing-jk/all-api-hub/commit/b29d702c1e4e22708f19d35b94ee76dad7972abe))
* **announcements:** show newest publications first ([#1672](https://github.com/qixing-jk/all-api-hub/issues/1672)) ([09a174c](https://github.com/qixing-jk/all-api-hub/commit/09a174cf8baab8c720d666c05f7c4081b6095b84))
* **community:** load and cache invitations and QR images remotely ([#1660](https://github.com/qixing-jk/all-api-hub/issues/1660)) ([e078da3](https://github.com/qixing-jk/all-api-hub/commit/e078da358cff3f4d909fc1a977a546c3c309a247))
* restore browser API compatibility on older Chromium ([#1624](https://github.com/qixing-jk/all-api-hub/issues/1624)) ([a32a5be](https://github.com/qixing-jk/all-api-hub/commit/a32a5beac0e3e6ac1cdfdec7c7098b0fad86dff8))
* **ui:** use contextual loading feedback across forms and lists ([#1665](https://github.com/qixing-jk/all-api-hub/issues/1665)) ([601f50d](https://github.com/qixing-jk/all-api-hub/commit/601f50d27485b3a22a6f638af5584fa49911e404))
* **webdav:** verify backup writes and support gateways without MOVE ([#1658](https://github.com/qixing-jk/all-api-hub/issues/1658)) ([479dbfa](https://github.com/qixing-jk/all-api-hub/commit/479dbfa6efa5a9a915ad24e2ae8814a07ff04fe5))


### Performance Improvements

* **ci:** reduce runner waits and reuse E2E builds ([#1626](https://github.com/qixing-jk/all-api-hub/issues/1626)) ([949bd8e](https://github.com/qixing-jk/all-api-hub/commit/949bd8e2ec8b15d16475617e5e4e6b8b4923d441))

## [4.3.0](https://github.com/qixing-jk/all-api-hub/compare/v4.2.0...v4.3.0) (2026-10-04)


### Features

* **accounts:** choose recent tab sites from the URL field ([#1600](https://github.com/qixing-jk/all-api-hub/issues/1600)) ([67290a0](https://github.com/qixing-jk/all-api-hub/commit/67290a045649314ee69ffc3479f4b7c787467c83))
* **accounts:** improve bookmark import recovery and guidance ([#1605](https://github.com/qixing-jk/all-api-hub/issues/1605)) ([9920d37](https://github.com/qixing-jk/all-api-hub/commit/9920d3798f291efd460f2bb2ad91cf34838bfb6c))
* **accounts:** reuse the current site in the URL field and fit the add-account dialog to small screens ([#1612](https://github.com/qixing-jk/all-api-hub/issues/1612)) ([f375f1d](https://github.com/qixing-jk/all-api-hub/commit/f375f1d5b46bf317ec64e3f8752f602c9d14d2ae))
* **api-credentials:** support request header overrides ([#1604](https://github.com/qixing-jk/all-api-hub/issues/1604)) ([4e5351f](https://github.com/qixing-jk/all-api-hub/commit/4e5351f16dba1d334c13db3fba4cb7822c7a5b75))
* **checkin:** display authoritative rewards in execution results ([#1595](https://github.com/qixing-jk/all-api-hub/issues/1595)) ([c192cad](https://github.com/qixing-jk/all-api-hub/commit/c192cad6254cf040bd5f83a1e27bfe5ca200dfef))
* **checkin:** optimize auto-detect discovery with early probe and silence false warnings on unsupported sites ([#1587](https://github.com/qixing-jk/all-api-hub/issues/1587)) ([8f2baf2](https://github.com/qixing-jk/all-api-hub/commit/8f2baf26a63d059a58e8b76d95d8e184fd0732a4))
* **checkin:** support ToolCode growth-center daily check-in ([#1599](https://github.com/qixing-jk/all-api-hub/issues/1599)) ([44cb377](https://github.com/qixing-jk/all-api-hub/commit/44cb37765d381e098dfdf6a1ef84f6c90726841e))
* **checkin:** unify method redetection across account actions ([#1611](https://github.com/qixing-jk/all-api-hub/issues/1611)) ([05f4552](https://github.com/qixing-jk/all-api-hub/commit/05f4552ea11c383b3b2bc5950b63824dd568b1dc))
* **credential-library:** monitor remaining allowance across credentials ([#1591](https://github.com/qixing-jk/all-api-hub/issues/1591)) ([29d8942](https://github.com/qixing-jk/all-api-hub/commit/29d8942049177e015738a652a123012821622409))
* **credential-profiles:** record the source page where a shared key was found ([#1597](https://github.com/qixing-jk/all-api-hub/issues/1597)) ([ef167db](https://github.com/qixing-jk/all-api-hub/commit/ef167db399dfa825a469d206bfbafb96992e194e))
* **dev:** add Browser API Lab and developer mode unlock easter egg ([#1603](https://github.com/qixing-jk/all-api-hub/issues/1603)) ([14417cb](https://github.com/qixing-jk/all-api-hub/commit/14417cbde115e9e00d1ae4d671a9b852a0f62927))
* **diagnostics:** add recent logs and reuse signed-in tabs for detection ([#1610](https://github.com/qixing-jk/all-api-hub/issues/1610)) ([8d74638](https://github.com/qixing-jk/all-api-hub/commit/8d7463862e685ed4276790cacd559d9ac5c2a20b))
* **diagnostics:** explain account detection failures across browser contexts ([#1592](https://github.com/qixing-jk/all-api-hub/issues/1592)) ([dedb5bd](https://github.com/qixing-jk/all-api-hub/commit/dedb5bd7ef2ab0725145b46edd830c9895601fc1))
* **freemodel:** support cookie accounts, API keys and model discovery ([#1601](https://github.com/qixing-jk/all-api-hub/issues/1601)) ([f4764de](https://github.com/qixing-jk/all-api-hub/commit/f4764de95ba5fa9a60d5849eb0ea8588b89bbc45))
* **grsai:** support console accounts and native key management ([#1594](https://github.com/qixing-jk/all-api-hub/issues/1594)) ([c94cdc0](https://github.com/qixing-jk/all-api-hub/commit/c94cdc0129200875f76d4055bd27aca40ecd5f65))
* **key-management:** surface progress and success for native key mutations ([#1590](https://github.com/qixing-jk/all-api-hub/issues/1590)) ([fe36df3](https://github.com/qixing-jk/all-api-hub/commit/fe36df353bfafc567ab22cdfbb7389ea31a6f589))
* **kimi:** add Kimi Open Platform accounts with model catalogs and CNY/USD pricing ([#1578](https://github.com/qixing-jk/all-api-hub/issues/1578)) ([2291640](https://github.com/qixing-jk/all-api-hub/commit/22916401a1b45cd1eb78d1083650c9734e33d72b))
* **managed-sites:** add gpt-load group management and migration ([#1607](https://github.com/qixing-jk/all-api-hub/issues/1607)) ([43b3aae](https://github.com/qixing-jk/all-api-hub/commit/43b3aaeda89dd2a6458bc8da87b3eb00e1362bd4))
* **new-api:** adapt account detection to rc.41 scoped access tokens ([#1579](https://github.com/qixing-jk/all-api-hub/issues/1579)) ([0954678](https://github.com/qixing-jk/all-api-hub/commit/09546784f37df6398ffd967464f873def45d9400))
* **omniroute:** add self-hosted gateway channel management ([#1577](https://github.com/qixing-jk/all-api-hub/issues/1577)) ([50261d5](https://github.com/qixing-jk/all-api-hub/commit/50261d57756c3e4a846642edf35e2a04dc2fe2f8))
* **options:** add sidebar footer with docs, star, sponsors, and community popover ([#1608](https://github.com/qixing-jk/all-api-hub/issues/1608)) ([e561141](https://github.com/qixing-jk/all-api-hub/commit/e561141078fff525d5af28d22cbc74318608818b))
* **tooling:** reuse shared local env across worktrees ([#1583](https://github.com/qixing-jk/all-api-hub/issues/1583)) ([8b78340](https://github.com/qixing-jk/all-api-hub/commit/8b7834027baffdaf67ec2da7404c81dbc13ab497))


### Bug Fixes

* **checkin:** recover discovery after save and improve method diagnostics ([#1598](https://github.com/qixing-jk/all-api-hub/issues/1598)) ([b23adba](https://github.com/qixing-jk/all-api-hub/commit/b23adba895f6de629236c702d71079e3e3d91671))
* **dev:** make browser startup opt-out ([455e1ce](https://github.com/qixing-jk/all-api-hub/commit/455e1ce63c08dfc746dea1ce5c5b3e705e26f2cb))
* **exports:** give each consumer the protocol address shape it owns ([#1584](https://github.com/qixing-jk/all-api-hub/issues/1584)) ([f8d9475](https://github.com/qixing-jk/all-api-hub/commit/f8d9475e232081bcbb2ce86961b6f8d9dcfe164b))
* **popup:** continue account flows in Options when side panels are unavailable ([#1602](https://github.com/qixing-jk/all-api-hub/issues/1602)) ([329b867](https://github.com/qixing-jk/all-api-hub/commit/329b86781a9074d09a40e2fb7710d741865674ae))
* **popup:** fill mobile and tablet extension viewports ([#1606](https://github.com/qixing-jk/all-api-hub/issues/1606)) ([8c83998](https://github.com/qixing-jk/all-api-hub/commit/8c8399825698a8dd1c4ca961dece10167b809a06))

## [4.2.0](https://github.com/qixing-jk/all-api-hub/compare/v4.1.0...v4.2.0) (2026-09-30)


### Features

* **accounts:** copy site addresses in bulk mode and improve toolbar affordances ([#1557](https://github.com/qixing-jk/all-api-hub/issues/1557)) ([aa9ccd5](https://github.com/qixing-jk/all-api-hub/commit/aa9ccd522083059ab12d8b1c09e01894460f030c))
* **auth:** add adapter-owned OAuth for New API family and Sub2API ([#1558](https://github.com/qixing-jk/all-api-hub/issues/1558)) ([875f0d3](https://github.com/qixing-jk/all-api-hub/commit/875f0d35549895bae85187a3569bd484bd50e8e3))
* **checkin:** support 小白Code daily check-in ([#1548](https://github.com/qixing-jk/all-api-hub/issues/1548)) ([ba5a78b](https://github.com/qixing-jk/all-api-hub/commit/ba5a78b3855b3433284fad682de4bab7bcb8148c))
* **credentials:** improve library guidance and desktop browsing ([#1547](https://github.com/qixing-jk/all-api-hub/issues/1547)) ([07a5aec](https://github.com/qixing-jk/all-api-hub/commit/07a5aec7fd04b03fda25aef81b807e74f3134966))
* **rix-api:** adapt 6.x deployments, tokens, model pricing, and routes ([#1379](https://github.com/qixing-jk/all-api-hub/issues/1379)) ([#1555](https://github.com/qixing-jk/all-api-hub/issues/1555)) ([c512e67](https://github.com/qixing-jk/all-api-hub/commit/c512e6776bf1a8f04f8f16cbc50e3351e81cb911))
* **sub2api:** support split-origin AI-ROUTER deployment, daily check-in, and live extension UI automation ([#1552](https://github.com/qixing-jk/all-api-hub/issues/1552)) ([3dc3a6e](https://github.com/qixing-jk/all-api-hub/commit/3dc3a6eb00c43073ab10a996d1a52071ecc77c52))
* **ui:** add restrained motion to options page navigation ([#1546](https://github.com/qixing-jk/all-api-hub/issues/1546)) ([f3a50f3](https://github.com/qixing-jk/all-api-hub/commit/f3a50f37af67734a505b9f6c20347bfb83eba055))
* **uninstall-survey:** add post-uninstall feedback survey and dev controls ([#1542](https://github.com/qixing-jk/all-api-hub/issues/1542)) ([9e521d3](https://github.com/qixing-jk/all-api-hub/commit/9e521d35b445441302c474a785d66d53799c6810))


### Bug Fixes

* **accounts:** restore income from zero-quota logs ([#1549](https://github.com/qixing-jk/all-api-hub/issues/1549)) ([c589f67](https://github.com/qixing-jk/all-api-hub/commit/c589f67c201122d7ab02b56b6e50ddf114f0c1d8))
* **background:** reclaim temporary pages left behind after an interrupted close ([#1551](https://github.com/qixing-jk/all-api-hub/issues/1551)) ([8d2c812](https://github.com/qixing-jk/all-api-hub/commit/8d2c8120dafe13e2c07982e94cbb3c48ec814717))
* **checkin:** align retry reasons and login wait budgets ([#1543](https://github.com/qixing-jk/all-api-hub/issues/1543)) ([b3f0a39](https://github.com/qixing-jk/all-api-hub/commit/b3f0a39f98de9654f1a2c363ba52ac2f406f1d9c))
* **ui:** align options and popup surfaces with the theme roles ([#1550](https://github.com/qixing-jk/all-api-hub/issues/1550)) ([df94d59](https://github.com/qixing-jk/all-api-hub/commit/df94d59c664787af6b05f3d149184edfa4d3f05c))
* **ui:** land anchored options arrivals without a vertical slide ([#1554](https://github.com/qixing-jk/all-api-hub/issues/1554)) ([53b4f6f](https://github.com/qixing-jk/all-api-hub/commit/53b4f6fd8f8eb04a2bd0cb359d59bd01f74457ba))

## [4.1.0](https://github.com/qixing-jk/all-api-hub/compare/v4.0.0...v4.1.0) (2026-09-25)


### Features

* **accounts:** rank the viewed tab above background related pages ([#1524](https://github.com/qixing-jk/all-api-hub/issues/1524)) ([0083d45](https://github.com/qixing-jk/all-api-hub/commit/0083d45845dd9bc6ff64d532e9f28c246a5d04ca))
* **checkin:** support AgentRouter mirror domain ps.air-outer.com ([#1534](https://github.com/qixing-jk/all-api-hub/issues/1534)) ([#1538](https://github.com/qixing-jk/all-api-hub/issues/1538)) ([0397566](https://github.com/qixing-jk/all-api-hub/commit/0397566804f75206ed1ef833e3055b0196c9065d))
* **dev:** bake an instance identity into local builds ([#1508](https://github.com/qixing-jk/all-api-hub/issues/1508)) ([c33dabc](https://github.com/qixing-jk/all-api-hub/commit/c33dabc5bd31c175e90e04a7b63d246e40190553))
* **integrations:** export credentials to AI Toolbox via aitoolbox:// deeplink ([#1516](https://github.com/qixing-jk/all-api-hub/issues/1516)) ([d41fbc3](https://github.com/qixing-jk/all-api-hub/commit/d41fbc3c402e6a59a85d0506dd9563830b9983fc))
* **rightcode:** add RightCode account integration ([#1540](https://github.com/qixing-jk/all-api-hub/issues/1540)) ([370e9dd](https://github.com/qixing-jk/all-api-hub/commit/370e9ddae6bf2956d22e5933db6e6b4ee1f96b33))
* **site-announcements:** reduce notification noise and enable polling by default for new profiles ([#1511](https://github.com/qixing-jk/all-api-hub/issues/1511)) ([663c281](https://github.com/qixing-jk/all-api-hub/commit/663c281c089c51934c24ddb2f031989ed83f1443))
* **site-detection:** name the resolved site type when it disagrees with the account ([#1527](https://github.com/qixing-jk/all-api-hub/issues/1527)) ([96345d5](https://github.com/qixing-jk/all-api-hub/commit/96345d51b8f9430001b9fc1af6ab867aec48ce94))
* **star-promotion:** add value-gated GitHub star prompts ([#1515](https://github.com/qixing-jk/all-api-hub/issues/1515)) ([918f864](https://github.com/qixing-jk/all-api-hub/commit/918f86409d0878ed3f127bd54ba9db83a55b4a2c))
* **verification:** bound persisted test results by age and owner liveness ([#1513](https://github.com/qixing-jk/all-api-hub/issues/1513)) ([61e3135](https://github.com/qixing-jk/all-api-hub/commit/61e3135ce582220784e0a55bd5461cc94092a3aa))


### Bug Fixes

* **account-dialog:** explain the self-hosted gateway prompt and keep the account form ([#1531](https://github.com/qixing-jk/all-api-hub/issues/1531)) ([b042fa5](https://github.com/qixing-jk/all-api-hub/commit/b042fa5527b87c6fe559f88a415ac0080a3811b3))
* **analytics:** de-conflate action ids and guard payload parity ([#1517](https://github.com/qixing-jk/all-api-hub/issues/1517)) ([dc3d6af](https://github.com/qixing-jk/all-api-hub/commit/dc3d6af78db01984ed7e1d2d250911782a789678))
* **auto-checkin:** explain check-in failures in plain language ([99ffb19](https://github.com/qixing-jk/all-api-hub/commit/99ffb19078df6e79d5167a0d789f805ac0ad9b1f))
* **auto-checkin:** retry same-day results that are not clear dead ends ([#1539](https://github.com/qixing-jk/all-api-hub/issues/1539)) ([e30624c](https://github.com/qixing-jk/all-api-hub/commit/e30624cc2a0e5da10e972792b92fac018a4c724f))
* **checkin:** confirm an unrecorded manual method before execution ([#1528](https://github.com/qixing-jk/all-api-hub/issues/1528)) ([3f97058](https://github.com/qixing-jk/all-api-hub/commit/3f970588a383f66cd9c181833211ea32bcc9155b))
* **product-analytics:** reduce background event volume ([#1514](https://github.com/qixing-jk/all-api-hub/issues/1514)) ([1ae434c](https://github.com/qixing-jk/all-api-hub/commit/1ae434cee6b2cb59ff959ae96cc6d2b91d5bd9cb))
* **settings:** index CLIProxyAPI and CPA aliases for managed site search ([#1535](https://github.com/qixing-jk/all-api-hub/issues/1535)) ([2a9256e](https://github.com/qixing-jk/all-api-hub/commit/2a9256ea9a4b5097c7843b4a0526cfdb56960e5e))
* stop doomed work and close two telemetry blind spots ([#1518](https://github.com/qixing-jk/all-api-hub/issues/1518)) ([57275a6](https://github.com/qixing-jk/all-api-hub/commit/57275a6ee9ad68c7e52bc9f009519b235d3fd4fb))
* **test:** correct shard weights for each shard's measured load ([#1507](https://github.com/qixing-jk/all-api-hub/issues/1507)) ([a522b80](https://github.com/qixing-jk/all-api-hub/commit/a522b80c5c2825160da3ff6ab04acf13c4b72a3d))
* **time:** unify day-key semantics on the local day boundary ([#1510](https://github.com/qixing-jk/all-api-hub/issues/1510)) ([cbf4e16](https://github.com/qixing-jk/all-api-hub/commit/cbf4e1628da7d9c5e4c82deae49c2abefb88fe45))
* **ui:** make button loading states legible and interruptible ([#1532](https://github.com/qixing-jk/all-api-hub/issues/1532)) ([4b8cfa8](https://github.com/qixing-jk/all-api-hub/commit/4b8cfa808a4cc94ea8f434ab825648ee2c053b6a))


### Performance Improvements

* **site-announcements:** window the cached announcement list ([#1530](https://github.com/qixing-jk/all-api-hub/issues/1530)) ([14181d3](https://github.com/qixing-jk/all-api-hub/commit/14181d302defc4b3a3188d865d722cca83aafb9c))

## [4.0.0](https://github.com/qixing-jk/all-api-hub/compare/v3.62.0...v4.0.0) (2026-09-20)


### Features

* **appearance:** add global interface density controls ([#1467](https://github.com/qixing-jk/all-api-hub/issues/1467)) ([1986f57](https://github.com/qixing-jk/all-api-hub/commit/1986f578ff7c22f4d1edf62f195d649f7e3c2f39))
* **appearance:** add independent text sizing ([#1474](https://github.com/qixing-jk/all-api-hub/issues/1474)) ([b33a403](https://github.com/qixing-jk/all-api-hub/commit/b33a403f7e1376c72ae0ec1e717aba1f413a7aca))
* **appearance:** add theme-aware font selection ([#1484](https://github.com/qixing-jk/all-api-hub/issues/1484)) ([6f70803](https://github.com/qixing-jk/all-api-hub/commit/6f70803d0cd7c9d7743b80455708277636d4e35c))
* **appearance:** complete density adaptation across feature pages ([#1469](https://github.com/qixing-jk/all-api-hub/issues/1469)) ([15e6d13](https://github.com/qixing-jk/all-api-hub/commit/15e6d134c97b5f7e90b160c60fabb058cc219747))
* **appearance:** extend density across shared controls and extension shells ([#1468](https://github.com/qixing-jk/all-api-hub/issues/1468)) ([8140436](https://github.com/qixing-jk/all-api-hub/commit/814043662866d6b0c8602e0f85eaf49dda54da42))
* **checkin:** classify results and surface reason-aware todos ([#1493](https://github.com/qixing-jk/all-api-hub/issues/1493)) ([6f55c63](https://github.com/qixing-jk/all-api-hub/commit/6f55c631e37d2864799e297dde02f07d3f504a89))
* **checkin:** preselect AgentRouter login method and enforce one account per provider ([#1497](https://github.com/qixing-jk/all-api-hub/issues/1497)) ([22c09a8](https://github.com/qixing-jk/all-api-hub/commit/22c09a8767b6d6b597633ba6d0101281205b8bd8))
* **checkin:** rediscover automatic methods before daily execution ([#1461](https://github.com/qixing-jk/all-api-hub/issues/1461)) ([ec9463e](https://github.com/qixing-jk/all-api-hub/commit/ec9463e36965e7b4783972a25cad95650efcb3df))
* **checkin:** support Genius Programmer daily check-in ([#1446](https://github.com/qixing-jk/all-api-hub/issues/1446)) ([aad6ec8](https://github.com/qixing-jk/all-api-hub/commit/aad6ec80306042a2d0853902a7ea6df759cff165))
* **dev:** add dev panel and consolidate debug controls ([#1496](https://github.com/qixing-jk/all-api-hub/issues/1496)) ([e7cc271](https://github.com/qixing-jk/all-api-hub/commit/e7cc271ac7291afbd025ebc24ce1a3c2dda3a71d))
* **model-list:** filter models by account group access ([#1473](https://github.com/qixing-jk/all-api-hub/issues/1473)) ([ebcc4ea](https://github.com/qixing-jk/all-api-hub/commit/ebcc4eaf477de723a46380b1c6653f3c624704af))
* **settings:** unify reset actions and simplify preference saving ([#1478](https://github.com/qixing-jk/all-api-hub/issues/1478)) ([ed1a789](https://github.com/qixing-jk/all-api-hub/commit/ed1a78945853878887e02684bef58ba777ba8029))
* **storage:** enable unlimited local storage and longer history retention ([#1460](https://github.com/qixing-jk/all-api-hub/issues/1460)) ([4da727b](https://github.com/qixing-jk/all-api-hub/commit/4da727b9db7b431594ea980dfa79ad8e401a7e13))
* **ui:** add appearance preferences and shared theme roles ([#1459](https://github.com/qixing-jk/all-api-hub/issues/1459)) ([91936be](https://github.com/qixing-jk/all-api-hub/commit/91936be917161a8efc9ce0414640fb56dc612c2d))
* **ui:** improve appearance controls and persist options layout ([#1485](https://github.com/qixing-jk/all-api-hub/issues/1485)) ([b2d3d61](https://github.com/qixing-jk/all-api-hub/commit/b2d3d61249c1421d1312e718dc6f3fc45ae4f017))
* **ui:** migrate feature pages to semantic theme colors ([#1458](https://github.com/qixing-jk/all-api-hub/issues/1458)) ([2c52a83](https://github.com/qixing-jk/all-api-hub/commit/2c52a834d265f11075a6b54f85bc48a4869baa47))
* **ui:** refine options workspace and make palette switches instant ([#1489](https://github.com/qixing-jk/all-api-hub/issues/1489)) ([6d24790](https://github.com/qixing-jk/all-api-hub/commit/6d2479020691f9098e5bb25bb4eda00e5f3ecbd8))
* **ui:** streamline overview automation panel ([#1491](https://github.com/qixing-jk/all-api-hub/issues/1491)) ([804bd13](https://github.com/qixing-jk/all-api-hub/commit/804bd13e155587bbf99297cecec7024521b77b1c))


### Bug Fixes

* **accounts:** exclude internal temporary pages from browsing context ([#1481](https://github.com/qixing-jk/all-api-hub/issues/1481)) ([9ef036e](https://github.com/qixing-jk/all-api-hub/commit/9ef036e611a97dc56e2c02ee5fe9475a74232847))
* **accounts:** restore account name sorting in the list sort menu ([#1501](https://github.com/qixing-jk/all-api-hub/issues/1501)) ([076207f](https://github.com/qixing-jk/all-api-hub/commit/076207f420e1395f4aec3f984f0bbd1b54d69f29))
* **aihubmix:** honor shared request limits and timeouts ([#1457](https://github.com/qixing-jk/all-api-hub/issues/1457)) ([d15a6e9](https://github.com/qixing-jk/all-api-hub/commit/d15a6e9224b8f5aa232d77d8a84859d9b8559f37))
* **checkin:** correct temporary-page execution and repeated account lookup errors ([#1479](https://github.com/qixing-jk/all-api-hub/issues/1479)) ([6512db8](https://github.com/qixing-jk/all-api-hub/commit/6512db8514f27288dac0189c8ee1c9a7559f0045))
* **checkin:** serialize AgentRouter logins and coalesce multi-account check-ins ([#1490](https://github.com/qixing-jk/all-api-hub/issues/1490)) ([2d891bc](https://github.com/qixing-jk/all-api-hub/commit/2d891bc397eec9e070b07cbf8494861783503a44))
* **e2e:** bound real-site sessions and surface detection failures ([#1492](https://github.com/qixing-jk/all-api-hub/issues/1492)) ([1492b3a](https://github.com/qixing-jk/all-api-hub/commit/1492b3a9e910c24d08dab41d92ebdca9a657d123))
* **e2e:** cover real-site imports without upstream model prerequisites ([#1477](https://github.com/qixing-jk/all-api-hub/issues/1477)) ([9fb412c](https://github.com/qixing-jk/all-api-hub/commit/9fb412cdedd9ccfaec680b819ebd00a46446f881))
* **e2e:** skip source-account checks instead of failing without secrets ([#1499](https://github.com/qixing-jk/all-api-hub/issues/1499)) ([d99cdb4](https://github.com/qixing-jk/all-api-hub/commit/d99cdb478d4f5bfcfb1c816f4f735dac139e5869))
* **keys:** prioritize foreground requests and resolve runtime secrets without inventory scans ([#1494](https://github.com/qixing-jk/all-api-hub/issues/1494)) ([7021df1](https://github.com/qixing-jk/all-api-hub/commit/7021df10091454ffb2174bd442deb221fdf0b73c))
* **octopus:** preserve channel import compatibility across versions ([#1455](https://github.com/qixing-jk/all-api-hub/issues/1455)) ([6134648](https://github.com/qixing-jk/all-api-hub/commit/6134648595450a1c5205b76ac58415aa4876e97e))
* **settings:** restore card sections and rework appearance settings ([#1503](https://github.com/qixing-jk/all-api-hub/issues/1503)) ([4971d1e](https://github.com/qixing-jk/all-api-hub/commit/4971d1ea1ea93617846d10d3ae2bde464faedaaf))
* **storage:** close read-modify-write races that revert newer data ([#1504](https://github.com/qixing-jk/all-api-hub/issues/1504)) ([ca61059](https://github.com/qixing-jk/all-api-hub/commit/ca610595bb5e0c50525eb7ac7ee1c8e722813cc9))
* **ui:** clarify status feedback across themes ([#1483](https://github.com/qixing-jk/all-api-hub/issues/1483)) ([3e98f54](https://github.com/qixing-jk/all-api-hub/commit/3e98f5499edf0787ca7cc58b89a4c610ff50b265))
* **ui:** restore focus rings and Chromium compatibility checks ([#1456](https://github.com/qixing-jk/all-api-hub/issues/1456)) ([f286124](https://github.com/qixing-jk/all-api-hub/commit/f286124555a8e044d9137c91160627fac091045d))
* **ui:** standardize responsive action layouts ([#1482](https://github.com/qixing-jk/all-api-hub/issues/1482)) ([b76cd53](https://github.com/qixing-jk/all-api-hub/commit/b76cd5309f57c03dec1cbf082ac059e3ed2c52da))
* **ui:** support button wrapping on older Chromium ([#1454](https://github.com/qixing-jk/all-api-hub/issues/1454)) ([d16fb5d](https://github.com/qixing-jk/all-api-hub/commit/d16fb5d86c8a694b09b7713c81cc7085c478160e))


### Performance Improvements

* **e2e:** run the heaviest specs in parallel so one file stops setting a shard's wall ([#1505](https://github.com/qixing-jk/all-api-hub/issues/1505)) ([2dade65](https://github.com/qixing-jk/all-api-hub/commit/2dade65e8c7478bf496a0c5f2f50a7adba570666))
* improve multi-account page loading and key-list feedback ([#1488](https://github.com/qixing-jk/all-api-hub/issues/1488)) ([4781d1a](https://github.com/qixing-jk/all-api-hub/commit/4781d1a80df7be0150d4f39b5df8aa6553f97a20))
* **test:** shard unit tests by measured file cost instead of file count ([#1506](https://github.com/qixing-jk/all-api-hub/issues/1506)) ([7a143c1](https://github.com/qixing-jk/all-api-hub/commit/7a143c142025ef8d20e2265500e5d1e0e8f758c0))


### Miscellaneous Chores

* release 4.0.0 ([cd1625f](https://github.com/qixing-jk/all-api-hub/commit/cd1625fc68504d563854acf829d4d8b28d8bcd2a))

## [3.62.0](https://github.com/qixing-jk/all-api-hub/compare/v3.61.0...v3.62.0) (2026-09-13)


### Features

* **accounts:** group and refine account sorting ([#1436](https://github.com/qixing-jk/all-api-hub/issues/1436)) ([85977e7](https://github.com/qixing-jk/all-api-hub/commit/85977e73fd96d4f3ee8fca51f8fd18e8aacd176c))
* **accounts:** group sorting controls and add settings shortcut ([#1433](https://github.com/qixing-jk/all-api-hub/issues/1433)) ([b68da88](https://github.com/qixing-jk/all-api-hub/commit/b68da88f1e25d3c29ce86074844d1ff5749255e9))
* **accounts:** review suspected duplicates and reduce check-in interruptions ([#1431](https://github.com/qixing-jk/all-api-hub/issues/1431)) ([9394a5b](https://github.com/qixing-jk/all-api-hub/commit/9394a5ba87faa95498b3448a6c70336360995a1c))
* **channels:** add New API advanced settings and improve dialog loading ([#1434](https://github.com/qixing-jk/all-api-hub/issues/1434)) ([a8045de](https://github.com/qixing-jk/all-api-hub/commit/a8045de73fa490a77014ec8e02f45647165f2842))
* **checkin:** add AgentRouter browser login check-in ([#1444](https://github.com/qixing-jk/all-api-hub/issues/1444)) ([c2c5f28](https://github.com/qixing-jk/all-api-hub/commit/c2c5f2857d064c172543bcb785caa0564829e2b6))
* **checkin:** add feedback reports and streamline account actions ([#1443](https://github.com/qixing-jk/all-api-hub/issues/1443)) ([420d369](https://github.com/qixing-jk/all-api-hub/commit/420d3697933b2c0eb9da3a0334160f342ff48963))
* **checkin:** keep manual batch check-in available when automation is off ([#1377](https://github.com/qixing-jk/all-api-hub/issues/1377)) ([ee16f76](https://github.com/qixing-jk/all-api-hub/commit/ee16f7667b39a84e878a231c5e1dde6ed4202f4b))
* **donehub:** add grouped advanced channel settings ([#1432](https://github.com/qixing-jk/all-api-hub/issues/1432)) ([d2dfb5e](https://github.com/qixing-jk/all-api-hub/commit/d2dfb5e93c8c0120e18f03d2e7c9521a453ba3b4))
* **keys:** clean up linked channels and clarify managed-site status ([#1440](https://github.com/qixing-jk/all-api-hub/issues/1440)) ([2492b7f](https://github.com/qixing-jk/all-api-hub/commit/2492b7f4ed0bc7511b2a59cd1ef438d034ac6860))
* **managed-sites:** migrate multi-key channels and unblock unrelated model sync ([#1439](https://github.com/qixing-jk/all-api-hub/issues/1439)) ([761c3f4](https://github.com/qixing-jk/all-api-hub/commit/761c3f4fe98a366b9d9bd819e2286d0ea961cc00))
* **managed-sites:** sort by popularity and add official deployment docs ([#1430](https://github.com/qixing-jk/all-api-hub/issues/1430)) ([cd37ec4](https://github.com/qixing-jk/all-api-hub/commit/cd37ec474a0efe7e05c703a4fd720a31d4d620c4))
* **managed-sites:** support multi-key channel editing and simplify setup ([#1437](https://github.com/qixing-jk/all-api-hub/issues/1437)) ([1bdd7c4](https://github.com/qixing-jk/all-api-hub/commit/1bdd7c47a7e8a401619c9afc6191659a66648a54))
* **managed-sites:** upgrade CLIProxyAPI export integration to provider management ([#1427](https://github.com/qixing-jk/all-api-hub/issues/1427)) ([d974506](https://github.com/qixing-jk/all-api-hub/commit/d974506ab024282d1a8f1ba632f23fe439ea6677))
* **model-pricing:** support tiered pricing across providers ([#1425](https://github.com/qixing-jk/all-api-hub/issues/1425)) ([59a7320](https://github.com/qixing-jk/all-api-hub/commit/59a7320325f565a2a3317860e6bf574a7eece7be))
* **preferences:** enable convenient check-in and account defaults ([#1429](https://github.com/qixing-jk/all-api-hub/issues/1429)) ([55d05b7](https://github.com/qixing-jk/all-api-hub/commit/55d05b7cb83a6812704a2cd81effabc19109fc95))
* **shield:** customize verification window dimensions ([#1422](https://github.com/qixing-jk/all-api-hub/issues/1422)) ([f12df39](https://github.com/qixing-jk/all-api-hub/commit/f12df392266279e7f9b6ee5be17ba8d10bb0e217))
* **sync:** add Secret Gist backups and simplify backup settings ([#1398](https://github.com/qixing-jk/all-api-hub/issues/1398)) ([b375984](https://github.com/qixing-jk/all-api-hub/commit/b3759842e97cc04b8e6ae21ba9e08da6ca4b6c96))
* **ui:** clarify account bulk selection and compact page actions ([#1445](https://github.com/qixing-jk/all-api-hub/issues/1445)) ([9436ddd](https://github.com/qixing-jk/all-api-hub/commit/9436ddd508d15468dadcc04d3a5bd10c5e73ee16))


### Bug Fixes

* **checkin:** confirm support before selecting or executing methods ([#1424](https://github.com/qixing-jk/all-api-hub/issues/1424)) ([e80884e](https://github.com/qixing-jk/all-api-hub/commit/e80884eb77c26a23964e0d52ec527473774e9524))
* complete gateway setup guidance and keep it optional ([#1435](https://github.com/qixing-jk/all-api-hub/issues/1435)) ([2ffe529](https://github.com/qixing-jk/all-api-hub/commit/2ffe529e1d92e616c5a6ad605ed406b61b5ef628))
* **dev:** exclude pnpm cache from file watching ([2e09922](https://github.com/qixing-jk/all-api-hub/commit/2e09922cecb2f2c9e8e4f5ffaad39847900abcb4))
* keep key imports responsive and eliminate duplicate requests ([#1438](https://github.com/qixing-jk/all-api-hub/issues/1438)) ([0f77339](https://github.com/qixing-jk/all-api-hub/commit/0f77339f92a54ce6b904ffe8270c5a612a2ab7ff))
* **key-management:** keep repaired keys importable before checks finish ([#1426](https://github.com/qixing-jk/all-api-hub/issues/1426)) ([8e707b8](https://github.com/qixing-jk/all-api-hub/commit/8e707b8a84a012cba8180c831425614c69963fcb))
* **managed-sites:** validate proxy URLs consistently across browsers ([#1441](https://github.com/qixing-jk/all-api-hub/issues/1441)) ([aac07b0](https://github.com/qixing-jk/all-api-hub/commit/aac07b02d3ba7c18e0ccb6783a0ad6797c4b60a6))

## [3.61.0](https://github.com/qixing-jk/all-api-hub/compare/v3.60.0...v3.61.0) (2026-09-08)


### Features

* **accounts:** add APIyi account compatibility ([#1413](https://github.com/qixing-jk/all-api-hub/issues/1413)) ([5c457f8](https://github.com/qixing-jk/all-api-hub/commit/5c457f86d750b750fb9de598012230e57eb3b063))
* **accounts:** auto-provision keys for all available groups ([#1404](https://github.com/qixing-jk/all-api-hub/issues/1404)) ([1f697b7](https://github.com/qixing-jk/all-api-hub/commit/1f697b79f427d0cb70eda7f485d905b12db6fe9a))
* **managed-sites:** support Sub2API channel migration ([#1415](https://github.com/qixing-jk/all-api-hub/issues/1415)) ([4161082](https://github.com/qixing-jk/all-api-hub/commit/41610825db20bcd3328a6a83d1b7f1e10ed36e45))
* refine check-in result categories and simplify filters ([#1418](https://github.com/qixing-jk/all-api-hub/issues/1418)) ([cc52485](https://github.com/qixing-jk/all-api-hub/commit/cc524857dec35708c0b6ad2e9cfccea10db4c804))
* **shield:** add local protection bypass history ([#1407](https://github.com/qixing-jk/all-api-hub/issues/1407)) ([0285615](https://github.com/qixing-jk/all-api-hub/commit/02856151364f3bef31fbeacbd4dd513105a35efb))
* **verification:** add selectable streaming test modes ([#1406](https://github.com/qixing-jk/all-api-hub/issues/1406)) ([499a6f6](https://github.com/qixing-jk/all-api-hub/commit/499a6f6817a30e538f15bb3b932082c990970ca3))


### Bug Fixes

* **accounts:** preserve New API manual token recovery and focus the input ([#1408](https://github.com/qixing-jk/all-api-hub/issues/1408)) ([44221e7](https://github.com/qixing-jk/all-api-hub/commit/44221e7c245242b2a0592f31edfa9e257be6d870))
* **accounts:** preserve valid credentials during New API detection ([#1414](https://github.com/qixing-jk/all-api-hub/issues/1414)) ([a904ddf](https://github.com/qixing-jk/all-api-hub/commit/a904ddf2e759495fa1d9a88722592610cf6793b9))
* **accounts:** verify browser identity before matching saved accounts ([#1412](https://github.com/qixing-jk/all-api-hub/issues/1412)) ([0353a30](https://github.com/qixing-jk/all-api-hub/commit/0353a30ba3e9b06946fa4557c5948140f10e283e))
* **e2e:** follow New API manual token recovery ([#1410](https://github.com/qixing-jk/all-api-hub/issues/1410)) ([abae4a9](https://github.com/qixing-jk/all-api-hub/commit/abae4a914bc52b951f6f0b2dfb1dff35a2402f0a))
* **e2e:** handle recovery fallbacks and deferred tab navigation ([#1416](https://github.com/qixing-jk/all-api-hub/issues/1416)) ([b56218c](https://github.com/qixing-jk/all-api-hub/commit/b56218c75aa2c05e96212d0b84d65e2f16900906))
* **managed-sites:** preserve upstream configuration during channel updates ([#1419](https://github.com/qixing-jk/all-api-hub/issues/1419)) ([07dc5e0](https://github.com/qixing-jk/all-api-hub/commit/07dc5e059a9663c476dd4b80c2cff450a0638c1d))
* **ui:** enlarge update log dialog reading area ([fe7de1a](https://github.com/qixing-jk/all-api-hub/commit/fe7de1a2dfcf2b21f7abac399851b00650b03a97))

## [3.60.0](https://github.com/qixing-jk/all-api-hub/compare/v3.59.0...v3.60.0) (2026-09-06)


### Features

* **account-onboarding:** improve recovery and manual guidance ([#1383](https://github.com/qixing-jk/all-api-hub/issues/1383)) ([5c40114](https://github.com/qixing-jk/all-api-hub/commit/5c40114e7f6316be126dc95d1c155dd6eabe6555))
* **checkin:** support Denxio daily check-in ([#1391](https://github.com/qixing-jk/all-api-hub/issues/1391)) ([ae0a221](https://github.com/qixing-jk/all-api-hub/commit/ae0a221c4400407aca7f64d6d733d2cb98dc013e))
* **managed-sites:** add DoneHub native channel resources ([#1397](https://github.com/qixing-jk/all-api-hub/issues/1397)) ([d02e60f](https://github.com/qixing-jk/all-api-hub/commit/d02e60f1d376730310d474e0713af83018fde87e))
* **managed-sites:** migrate Claude Code Hub channels to native resources ([#1394](https://github.com/qixing-jk/all-api-hub/issues/1394)) ([fd4c27b](https://github.com/qixing-jk/all-api-hub/commit/fd4c27bee3244cfdd2b9a8c6ec7962a44fecfa7b))
* **managed-sites:** migrate Octopus channels to native resources ([#1400](https://github.com/qixing-jk/all-api-hub/issues/1400)) ([6d18e8f](https://github.com/qixing-jk/all-api-hub/commit/6d18e8fc823aae2f38e5b978cfa183c3097f1df5))
* **managed-sites:** migrate Veloera channels to native resources ([#1396](https://github.com/qixing-jk/all-api-hub/issues/1396)) ([26ca8ab](https://github.com/qixing-jk/all-api-hub/commit/26ca8aba318dc355995f28a3f56b4cdc879cf776))
* **options:** add responsive product guidance ([#1393](https://github.com/qixing-jk/all-api-hub/issues/1393)) ([33e02e8](https://github.com/qixing-jk/all-api-hub/commit/33e02e83ffdd9ff8f0ab7aa5d5de305ddb5bdc70))


### Bug Fixes

* **axonhub:** make channel updates schema-resilient ([#1392](https://github.com/qixing-jk/all-api-hub/issues/1392)) ([48d2e23](https://github.com/qixing-jk/all-api-hub/commit/48d2e2311690772d8b6853595434ead58e4a9c2b))
* **checkin:** persist capability loss and refine safe retries ([#1402](https://github.com/qixing-jk/all-api-hub/issues/1402)) ([30670db](https://github.com/qixing-jk/all-api-hub/commit/30670dbb1d4213c43862fc3f9f86904888856ac1))
* **checkin:** route AnyRouter sign-in through protected context ([#1381](https://github.com/qixing-jk/all-api-hub/issues/1381)) ([0cdb4c8](https://github.com/qixing-jk/all-api-hub/commit/0cdb4c8064aeefd97e1dcdd3fe56e53fc1c495cf))
* **managed-sites:** restore channel search and precise navigation ([#1401](https://github.com/qixing-jk/all-api-hub/issues/1401)) ([ced288d](https://github.com/qixing-jk/all-api-hub/commit/ced288d8974e8e93f1cb48b5b438cdb179e6f435))
* **octopus:** support v0.13 channel management ([#1382](https://github.com/qixing-jk/all-api-hub/issues/1382)) ([9d14868](https://github.com/qixing-jk/all-api-hub/commit/9d14868669594d0fccfa0caee1b0053fd0a94a87))
* **sub2api:** recover browser-bound auth sessions ([#1387](https://github.com/qixing-jk/all-api-hub/issues/1387)) ([d534133](https://github.com/qixing-jk/all-api-hub/commit/d534133257e32f30de08a1f0f6fd247445b41384))


### Performance Improvements

* **test:** reduce CI unit test wall time ([#1370](https://github.com/qixing-jk/all-api-hub/issues/1370)) ([7ee200d](https://github.com/qixing-jk/all-api-hub/commit/7ee200dbc030633cf777eb697558ef6cfede6755))

## [3.59.0](https://github.com/qixing-jk/all-api-hub/compare/v3.58.0...v3.59.0) (2026-08-27)


### Features

* **api-credentials:** add DeepSeek/GLM/Kimi/OpenCode Go telemetry and isolate telemetry pipeline ([#1364](https://github.com/qixing-jk/all-api-hub/issues/1364)) ([d98b2a1](https://github.com/qixing-jk/all-api-hub/commit/d98b2a1abb4c5a57b36d10ef7699ec9bfde4b86c))
* **checkin:** add method discovery and readiness workspace ([#1350](https://github.com/qixing-jk/all-api-hub/issues/1350)) ([fe2d33c](https://github.com/qixing-jk/all-api-hub/commit/fe2d33cbd4ecd5f3f58d06b6d453e652932ddb8b))
* **checkin:** add Sub2API Pro method discovery and safe execution ([#1354](https://github.com/qixing-jk/all-api-hub/issues/1354)) ([aee1d39](https://github.com/qixing-jk/all-api-hub/commit/aee1d3974d4e817e0f8ee02f91d1bef211ea96fc))
* **checkin:** complete release recovery experience ([#1357](https://github.com/qixing-jk/all-api-hub/issues/1357)) ([80c3909](https://github.com/qixing-jk/all-api-hub/commit/80c39098107480496ed31c16c0e1cb99de467bf2))
* **checkin:** support method-aware account configuration ([#1340](https://github.com/qixing-jk/all-api-hub/issues/1340)) ([bcd689f](https://github.com/qixing-jk/all-api-hub/commit/bcd689f9822e21c8df4aafe36caf9680175802ad))


### Bug Fixes

* **account:** avoid blocking on post-save refresh ([#1359](https://github.com/qixing-jk/all-api-hub/issues/1359)) ([8eada8a](https://github.com/qixing-jk/all-api-hub/commit/8eada8ab660946d3847d533c517aff4da63cca3c))
* **checkin:** harden execution certainty and retries ([#1352](https://github.com/qixing-jk/all-api-hub/issues/1352)) ([30ccce3](https://github.com/qixing-jk/all-api-hub/commit/30ccce34331e65b21e4bbed597baf9ca5a3dbb58))
* **e2e:** harden real-site compatibility, cleanup, and artifacts ([#1356](https://github.com/qixing-jk/all-api-hub/issues/1356)) ([fcc000e](https://github.com/qixing-jk/all-api-hub/commit/fcc000eef90f7494db46fc3fd9f39a859e57e1dc))
* **model-list:** correct ratio and optimal-group indicators ([#1348](https://github.com/qixing-jk/all-api-hub/issues/1348)) ([2d99ec4](https://github.com/qixing-jk/all-api-hub/commit/2d99ec4891d3b95256331517ff5e7fbe59da1208))
* **popup:** stabilize selects across page zoom ([#1347](https://github.com/qixing-jk/all-api-hub/issues/1347)) ([8621fe5](https://github.com/qixing-jk/all-api-hub/commit/8621fe50d6228ce40e99f5e99f7ec9cec6a5913e))
* **settings:** improve responsive card layouts ([#1361](https://github.com/qixing-jk/all-api-hub/issues/1361)) ([e5cc797](https://github.com/qixing-jk/all-api-hub/commit/e5cc797d6ca9464e3dcdddf7a54e6ac7302d59c7))
* **settings:** save inputs on blur ([#1346](https://github.com/qixing-jk/all-api-hub/issues/1346)) ([81b9f15](https://github.com/qixing-jk/all-api-hub/commit/81b9f15f863e65941fc0a336281ded464754f11f))
* **sub2api:** harden auth credential durability ([#1343](https://github.com/qixing-jk/all-api-hub/issues/1343)) ([634f28b](https://github.com/qixing-jk/all-api-hub/commit/634f28bfeff6d6ba20e61836c1961d7e26499a1a))
* **ui:** wrap long localized dialog actions ([#1365](https://github.com/qixing-jk/all-api-hub/issues/1365)) ([e67ed0a](https://github.com/qixing-jk/all-api-hub/commit/e67ed0a55b0a23dc3f59c9a23079820c991736d9))


### Performance Improvements

* **account:** virtualize account list outside reorder mode ([#1369](https://github.com/qixing-jk/all-api-hub/issues/1369)) ([5ec9fd4](https://github.com/qixing-jk/all-api-hub/commit/5ec9fd476dd3aa03ecad6158d15a022202d9f32b))
* **i18n:** lazy-load locale resources ([#1351](https://github.com/qixing-jk/all-api-hub/issues/1351)) ([e4d30db](https://github.com/qixing-jk/all-api-hub/commit/e4d30db46c5adc9d6f919976ce00eb357965477c))
* **popup:** add startup skeleton and defer heavy export/analytics assets ([#1363](https://github.com/qixing-jk/all-api-hub/issues/1363)) ([e68ddda](https://github.com/qixing-jk/all-api-hub/commit/e68ddda408f37aa7b541dd76bf23efca59cc2176))
* **test:** reduce CI unit-test wall time (real-wait removal + large-file splits) ([#1362](https://github.com/qixing-jk/all-api-hub/issues/1362)) ([66906f2](https://github.com/qixing-jk/all-api-hub/commit/66906f299b6d55d0f8032ff9e9327acdbe3c4256))

## [3.58.0](https://github.com/qixing-jk/all-api-hub/compare/v3.57.0...v3.58.0) (2026-08-21)


### Features

* **account:** add ModelFlare account support ([#1335](https://github.com/qixing-jk/all-api-hub/issues/1335)) ([2915b2c](https://github.com/qixing-jk/all-api-hub/commit/2915b2c8f621ba235ee35099e5dedd199e371549))
* **managed-sites:** migrate New API channels to native resource management ([#1329](https://github.com/qixing-jk/all-api-hub/issues/1329)) ([93096fc](https://github.com/qixing-jk/all-api-hub/commit/93096fca6fd9ad86ddc0d292d5afdd49d7f7fe44))
* **web-ai-api-check:** enhance base64 credential extraction ([#1337](https://github.com/qixing-jk/all-api-hub/issues/1337)) ([d796056](https://github.com/qixing-jk/all-api-hub/commit/d7960564a0ef19f699eac9a59fc20de1a7622229))


### Bug Fixes

* **account-management:** keep list controls reachable ([#1332](https://github.com/qixing-jk/all-api-hub/issues/1332)) ([d7cf255](https://github.com/qixing-jk/all-api-hub/commit/d7cf25543bd4ecfdb26029f143f6b13d9ba0653d))
* **account:** detect modern New API white-label sessions ([#1331](https://github.com/qixing-jk/all-api-hub/issues/1331)) ([d910866](https://github.com/qixing-jk/all-api-hub/commit/d910866898b6c8122ba87187c46aeba5c699153b))
* **account:** support current V-API account workflows ([#1336](https://github.com/qixing-jk/all-api-hub/issues/1336)) ([f27f0c6](https://github.com/qixing-jk/all-api-hub/commit/f27f0c6b9d7dc4b3e15e92dcb847721f09791a79))
* **cc-switch:** resolve Codex endpoint from model discovery ([#1338](https://github.com/qixing-jk/all-api-hub/issues/1338)) ([8e0980a](https://github.com/qixing-jk/all-api-hub/commit/8e0980a54f1ef36d6a007888fbcbd35279de2fad))
* **content:** keep API check dialog close action clickable ([#1339](https://github.com/qixing-jk/all-api-hub/issues/1339)) ([2266f60](https://github.com/qixing-jk/all-api-hub/commit/2266f609bfe35501529f1e2d9c7bc99977b8ccce))
* **sub2api:** detect deployment site name ([#1334](https://github.com/qixing-jk/all-api-hub/issues/1334)) ([0944080](https://github.com/qixing-jk/all-api-hub/commit/09440809dcbcb29703b9a77f77e0a1a4465d1cbe))

## [3.57.0](https://github.com/qixing-jk/all-api-hub/compare/v3.56.0...v3.57.0) (2026-08-19)


### Features

* **credentials:** associate API profiles with account keys ([#1322](https://github.com/qixing-jk/all-api-hub/issues/1322)) ([0bbd67f](https://github.com/qixing-jk/all-api-hub/commit/0bbd67f4c28885e30b332a0b8ed13a3ffe09753e))
* **export:** reorganize export actions by destination ([#1315](https://github.com/qixing-jk/all-api-hub/issues/1315)) ([d1c5aae](https://github.com/qixing-jk/all-api-hub/commit/d1c5aaef840531c5b611f0f6c400940b28fcc636))
* **integrations:** support Kelivo mobile provider export ([#1302](https://github.com/qixing-jk/all-api-hub/issues/1302)) ([fb1c335](https://github.com/qixing-jk/all-api-hub/commit/fb1c335a44aea6997fcc2fb4541a65fa95226056))
* **model-list:** add workload-aware price comparison ([#1298](https://github.com/qixing-jk/all-api-hub/issues/1298)) ([63549ec](https://github.com/qixing-jk/all-api-hub/commit/63549ec1cd7a5b58e4307253e63c243197ca9e73))
* **model-list:** improve price comparison grouping and access ([#1304](https://github.com/qixing-jk/all-api-hub/issues/1304)) ([18e0de3](https://github.com/qixing-jk/all-api-hub/commit/18e0de3332b46832e69c4f39cb7c54107e86df0b))
* **model-list:** normalize identities for price comparison ([#1307](https://github.com/qixing-jk/all-api-hub/issues/1307)) ([42d353b](https://github.com/qixing-jk/all-api-hub/commit/42d353b7164c1a2552c50d9a5029c3743253f2a5))


### Bug Fixes

* **api:** preserve compatible token pagination ([#1319](https://github.com/qixing-jk/all-api-hub/issues/1319)) ([8398edb](https://github.com/qixing-jk/all-api-hub/commit/8398edbdd96e66797ec4f9080cd5938c0436c7da))
* **docs:** prevent artifact-only translation PRs ([#1309](https://github.com/qixing-jk/all-api-hub/issues/1309)) ([b0382e1](https://github.com/qixing-jk/all-api-hub/commit/b0382e1d00736a433603b1a99759b7a1e6ecb861))
* **docs:** surface translation failures and sync locales ([#1306](https://github.com/qixing-jk/all-api-hub/issues/1306)) ([51e6d6d](https://github.com/qixing-jk/all-api-hub/commit/51e6d6d7e9922ada36ea6b4441c18715a44df2da))
* **octopus:** support current cookie-authenticated deployments ([#1324](https://github.com/qixing-jk/all-api-hub/issues/1324)) ([141c1bb](https://github.com/qixing-jk/all-api-hub/commit/141c1bb9297bf1b4449b522e954ce88198c2c48d))


### Performance Improvements

* **icons:** reduce Lobe icon bundle overhead ([#1314](https://github.com/qixing-jk/all-api-hub/issues/1314)) ([b303326](https://github.com/qixing-jk/all-api-hub/commit/b303326dd96be734b08c15298f4a743a63cf9633))

## [3.56.0](https://github.com/qixing-jk/all-api-hub/compare/v3.55.0...v3.56.0) (2026-08-13)


### Features

* **api-credentials:** group profiles by endpoint ([#1291](https://github.com/qixing-jk/all-api-hub/issues/1291)) ([a1495cd](https://github.com/qixing-jk/all-api-hub/commit/a1495cdeaf4265dcfbbc28c43d5b53a021403f21))
* **integrations:** support Cursor++ provider export ([#1278](https://github.com/qixing-jk/all-api-hub/issues/1278)) ([9d8a854](https://github.com/qixing-jk/all-api-hub/commit/9d8a854f646f22517b25ce7634bc29245bd20bba))
* **key-management:** import repaired keys into managed sites ([#1276](https://github.com/qixing-jk/all-api-hub/issues/1276)) ([0d736ea](https://github.com/qixing-jk/all-api-hub/commit/0d736eaf3cb0fda5ddf4a94303d5d61b602b8cd1))
* **key-management:** reconcile account keys with native resources ([#1287](https://github.com/qixing-jk/all-api-hub/issues/1287)) ([4dab6e9](https://github.com/qixing-jk/all-api-hub/commit/4dab6e9885d4baf62ba16cbafb0f4e0d6c5dc9e3))
* **managed-sites:** add native Sub2API resource management ([#1282](https://github.com/qixing-jk/all-api-hub/issues/1282)) ([7f0e4cb](https://github.com/qixing-jk/all-api-hub/commit/7f0e4cba0deb78f36bfae74af2ad9fbd9b7c1125))
* **model-list:** add personalized OpenRouter catalogs ([#1273](https://github.com/qixing-jk/all-api-hub/issues/1273)) ([63ff754](https://github.com/qixing-jk/all-api-hub/commit/63ff75472304f1d91c2e01439ace6c2638fbdbf0))
* **model-list:** display cache token pricing ([#1290](https://github.com/qixing-jk/all-api-hub/issues/1290)) ([1b06fde](https://github.com/qixing-jk/all-api-hub/commit/1b06fde7883cf9ba9bc349cc1623cded8d4a7a81))
* **ui:** add filtered multi-select bulk actions ([#1294](https://github.com/qixing-jk/all-api-hub/issues/1294)) ([d33a72c](https://github.com/qixing-jk/all-api-hub/commit/d33a72cc626783ac31a5481f2e1da59aaa66b39c))


### Bug Fixes

* **api-verification:** support provider-compatible API protocols ([#1295](https://github.com/qixing-jk/all-api-hub/issues/1295)) ([1688c48](https://github.com/qixing-jk/all-api-hub/commit/1688c4844db0cd4aab0bb5eabc91a83b35d1b30e))
* **api:** restore provider key compatibility ([#1293](https://github.com/qixing-jk/all-api-hub/issues/1293)) ([73f3090](https://github.com/qixing-jk/all-api-hub/commit/73f309050b001923a306ea3e1744ebc719d32789))
* **auto-checkin:** clarify failed check-in page action ([#1275](https://github.com/qixing-jk/all-api-hub/issues/1275)) ([d235941](https://github.com/qixing-jk/all-api-hub/commit/d2359419f908cbce5e9d47b233792036c98131cf))
* **e2e:** align OpenCloud real-site target ([3f58001](https://github.com/qixing-jk/all-api-hub/commit/3f5800187b7511083b7c630a06d9543da0dbc84f))
* **managed-sites:** migrate channel configs to scoped storage ([#1277](https://github.com/qixing-jk/all-api-hub/issues/1277)) ([31c652e](https://github.com/qixing-jk/all-api-hub/commit/31c652ec3717961e466ded695c049c426245f45d))
* **managed-sites:** use native editors for channel imports ([#1279](https://github.com/qixing-jk/all-api-hub/issues/1279)) ([bfc6e44](https://github.com/qixing-jk/all-api-hub/commit/bfc6e446b7beba12e7f56db15cef8360569808c0))
* **options:** keep page header actions reachable ([#1288](https://github.com/qixing-jk/all-api-hub/issues/1288)) ([ed1a7d8](https://github.com/qixing-jk/all-api-hub/commit/ed1a7d8da8f4afb2d20d00103efdee2a039c9a06))

## [3.55.0](https://github.com/qixing-jk/all-api-hub/compare/v3.54.0...v3.55.0) (2026-08-08)


### Features

* **account-keys:** add OpenRouter inventory and capability-aware quick actions ([#1260](https://github.com/qixing-jk/all-api-hub/issues/1260)) ([ad58187](https://github.com/qixing-jk/all-api-hub/commit/ad5818789453fd341a41c9fd62578ce57c22ef15))
* **guidance:** add unified API onboarding ([#1237](https://github.com/qixing-jk/all-api-hub/issues/1237)) ([8160466](https://github.com/qixing-jk/all-api-hub/commit/8160466f9fd3597693a326831fd905081dab3162))
* **i18n:** add Brazilian Portuguese locale ([#1240](https://github.com/qixing-jk/all-api-hub/issues/1240)) ([4fec675](https://github.com/qixing-jk/all-api-hub/commit/4fec675ddec96d0eb28382eade96ee90012b813e))
* **i18n:** add German locale ([#1264](https://github.com/qixing-jk/all-api-hub/issues/1264)) ([7f3f2a3](https://github.com/qixing-jk/all-api-hub/commit/7f3f2a32c511bc8b6962b7e252f380e33cebe093))
* **keys:** unify saved key resource presentation ([#1253](https://github.com/qixing-jk/all-api-hub/issues/1253)) ([a81376d](https://github.com/qixing-jk/all-api-hub/commit/a81376d1331d361912a4f5e52a9e65b0b52e6169))
* **model-list:** add OpenRouter public model catalog ([#1266](https://github.com/qixing-jk/all-api-hub/issues/1266)) ([476fc80](https://github.com/qixing-jk/all-api-hub/commit/476fc80523e54c29f7139f4a6551fb1f46b825db))
* **model-list:** present OpenRouter native model details ([#1269](https://github.com/qixing-jk/all-api-hub/issues/1269)) ([a93e99b](https://github.com/qixing-jk/all-api-hub/commit/a93e99b2932e808a0556387c58eb670a906c4289))
* **new-api:** manage extension-owned sessions ([#1267](https://github.com/qixing-jk/all-api-hub/issues/1267)) ([64744fb](https://github.com/qixing-jk/all-api-hub/commit/64744fb743f69df9d707de405327a821dc140c04))
* **onboarding:** streamline account setup guidance ([#1242](https://github.com/qixing-jk/all-api-hub/issues/1242)) ([17e587c](https://github.com/qixing-jk/all-api-hub/commit/17e587c65b7e286eafd9857da3bcd716a626183e))
* **openrouter:** add native key management ([#1255](https://github.com/qixing-jk/all-api-hub/issues/1255)) ([d4d3cb4](https://github.com/qixing-jk/all-api-hub/commit/d4d3cb4634e5f50efa60184206be4a9c5e25f422))
* **product-announcements:** support extension CTAs ([#1241](https://github.com/qixing-jk/all-api-hub/issues/1241)) ([3518cb6](https://github.com/qixing-jk/all-api-hub/commit/3518cb6a9c87c1a93c79a58f065241b1f75a7f38))
* **protection-bypass:** add automatic verification opening mode ([#1243](https://github.com/qixing-jk/all-api-hub/issues/1243)) ([ba8333d](https://github.com/qixing-jk/all-api-hub/commit/ba8333d7ba61f85b4ae00652d2b6a4d6d8c2069f))
* **protection-bypass:** add development trigger and prefer background tabs ([#1239](https://github.com/qixing-jk/all-api-hub/issues/1239)) ([b12c2dd](https://github.com/qixing-jk/all-api-hub/commit/b12c2ddc0fe1ca0446ac42bcc3ae88dc77a8366b))
* **sub2api:** repair missing group key coverage ([#1248](https://github.com/qixing-jk/all-api-hub/issues/1248)) ([602c674](https://github.com/qixing-jk/all-api-hub/commit/602c674cb63727d21e6e5e18798973fe09320198))


### Bug Fixes

* **ai-api:** fall back to unversioned model endpoint ([#1254](https://github.com/qixing-jk/all-api-hub/issues/1254)) ([688ca3e](https://github.com/qixing-jk/all-api-hub/commit/688ca3e95fb0802d50506db26c896ff01fa2cfc1))
* **api-credentials:** support custom telemetry endpoints ([#1249](https://github.com/qixing-jk/all-api-hub/issues/1249)) ([2511c10](https://github.com/qixing-jk/all-api-hub/commit/2511c10f797e920ddbbc9ddb86c9b4b9063807ee))
* **background:** make toolbar sidepanel routing cold-start safe ([#1252](https://github.com/qixing-jk/all-api-hub/issues/1252)) ([c24c226](https://github.com/qixing-jk/all-api-hub/commit/c24c226274aff16f4bb40bf0b66723d93d36e686))
* **e2e:** prevent repeated New API session-limit logins ([#1265](https://github.com/qixing-jk/all-api-hub/issues/1265)) ([42e6a90](https://github.com/qixing-jk/all-api-hub/commit/42e6a90b97cfbb6f21df61f0c0e7bfffb59c6c88))
* **key-management:** stabilize native key editor footer and loading ([#1258](https://github.com/qixing-jk/all-api-hub/issues/1258)) ([2ac9daf](https://github.com/qixing-jk/all-api-hub/commit/2ac9dafbbfc80f526ad458e590b4b6825fb9c651))
* **new-api:** support modern managed-site verification ([#1263](https://github.com/qixing-jk/all-api-hub/issues/1263)) ([ddfd0fd](https://github.com/qixing-jk/all-api-hub/commit/ddfd0fd198a22535f9ed65d6fd1d0d41b5d07758))
* **webdav:** support asynchronous upload verification ([#1268](https://github.com/qixing-jk/all-api-hub/issues/1268)) ([9edaf21](https://github.com/qixing-jk/all-api-hub/commit/9edaf21c431b965929649e6e9bbfa49c7654e017))

## [3.54.0](https://github.com/qixing-jk/all-api-hub/compare/v3.53.0...v3.54.0) (2026-07-31)


### Features

* **axonhub:** cut over managed channels to native resources ([#1226](https://github.com/qixing-jk/all-api-hub/issues/1226)) ([6a6540f](https://github.com/qixing-jk/all-api-hub/commit/6a6540fb693dd07e09cf4a5ea45705945f4d33d4))
* **openrouter:** add initial account support ([#1222](https://github.com/qixing-jk/all-api-hub/issues/1222)) ([14eee41](https://github.com/qixing-jk/all-api-hub/commit/14eee41fe6e16c898b7074b2718d5feb4f9f4ff5))
* **protection-bypass:** add intent-aware automatic bypass controls ([#1232](https://github.com/qixing-jk/all-api-hub/issues/1232)) ([11cbeb6](https://github.com/qixing-jk/all-api-hub/commit/11cbeb6ff2d5fed012312d02bfa73f11fa505381))
* **protection-bypass:** configure automatic feature policy ([#1236](https://github.com/qixing-jk/all-api-hub/issues/1236)) ([33f54d0](https://github.com/qixing-jk/all-api-hub/commit/33f54d0f8c14834808e030658e1510163c81733e))


### Bug Fixes

* **managed-sites:** confirm native bulk deletion ([#1227](https://github.com/qixing-jk/all-api-hub/issues/1227)) ([fcb9888](https://github.com/qixing-jk/all-api-hub/commit/fcb98884fdb8702474440f6daaa97386f0ea9986))
* **new-api:** support rc22 account auto-detection ([#1221](https://github.com/qixing-jk/all-api-hub/issues/1221)) ([da6672e](https://github.com/qixing-jk/all-api-hub/commit/da6672ef14c3a827891e0b58cc8be133711f4da6))
* **product-announcements:** prefer bundled notices in development ([#1234](https://github.com/qixing-jk/all-api-hub/issues/1234)) ([46f02dc](https://github.com/qixing-jk/all-api-hub/commit/46f02dc6b03d02b571ed631d4c4f698bfaf78742))
* start invite link timeout after limiter dispatch ([#1212](https://github.com/qixing-jk/all-api-hub/issues/1212)) ([509fd86](https://github.com/qixing-jk/all-api-hub/commit/509fd86a9b272c49b4d5448c9e5900e6c5987fc1))
* **ui:** prevent modal drag-out dismissal ([#1225](https://github.com/qixing-jk/all-api-hub/issues/1225)) ([d49be60](https://github.com/qixing-jk/all-api-hub/commit/d49be600eabb3af61bbf164f6b58ab030980fade))


### Performance Improvements

* **accounts:** bound bulk invite-link copy latency ([#1210](https://github.com/qixing-jk/all-api-hub/issues/1210)) ([b29b895](https://github.com/qixing-jk/all-api-hub/commit/b29b895f171c27e789847d719a9af6f24cc61a74))

## [3.53.0](https://github.com/qixing-jk/all-api-hub/compare/v3.52.0...v3.53.0) (2026-07-22)


### Features

* **accounts:** expand affiliate invite-link support ([#1203](https://github.com/qixing-jk/all-api-hub/issues/1203)) ([24df684](https://github.com/qixing-jk/all-api-hub/commit/24df684713b16256283bc0d0d884508bee6174f8))
* **cc-switch:** support Grok CLI and Hermes exports ([#1204](https://github.com/qixing-jk/all-api-hub/issues/1204)) ([6236dca](https://github.com/qixing-jk/all-api-hub/commit/6236dca3547318d3d3c0409648ebfaef9cf9e78a))
* **kilocode:** improve V7 provider exports ([#1194](https://github.com/qixing-jk/all-api-hub/issues/1194)) ([3c1f6ed](https://github.com/qixing-jk/all-api-hub/commit/3c1f6edfabf95d5817bf39ce7e84a79f65ea0627))
* **model-list:** classify and display model vendors ([#1184](https://github.com/qixing-jk/all-api-hub/issues/1184)) ([a1ef3e9](https://github.com/qixing-jk/all-api-hub/commit/a1ef3e960880a3cd56caaef147cbb440c8c95260))
* **options:** preserve key and model selections in history ([#1174](https://github.com/qixing-jk/all-api-hub/issues/1174)) ([6f84e64](https://github.com/qixing-jk/all-api-hub/commit/6f84e640f7b1685535a0b543dc1739ed1ea49fdb))


### Bug Fixes

* **account-dialog:** apply auth default to automatic URL prefill ([#1197](https://github.com/qixing-jk/all-api-hub/issues/1197)) ([c5d9b49](https://github.com/qixing-jk/all-api-hub/commit/c5d9b493e09598a2d913b078064f29aaff8ae369))
* **accounts:** represent today statistics availability ([#1195](https://github.com/qixing-jk/all-api-hub/issues/1195)) ([0653c22](https://github.com/qixing-jk/all-api-hub/commit/0653c2269afc2ed2cf0ea7f630eb9d0b15984f7e))
* **content:** prevent temporary title feedback loops ([#1180](https://github.com/qixing-jk/all-api-hub/issues/1180)) ([9093d67](https://github.com/qixing-jk/all-api-hub/commit/9093d6722855f079b1837b1bd7f7ff3358c80e18))
* **model-list:** correct account-scoped group semantics ([#1188](https://github.com/qixing-jk/all-api-hub/issues/1188)) ([93e335c](https://github.com/qixing-jk/all-api-hub/commit/93e335c4de652886d73f70dadf11a816673abaa4))
* **site-announcements:** preserve read state beyond content cache ([#1196](https://github.com/qixing-jk/all-api-hub/issues/1196)) ([9667fcd](https://github.com/qixing-jk/all-api-hub/commit/9667fcd66d2183962bef80a600b534638ee4b74f))
* **temp-window:** preserve source context across background flows ([#1183](https://github.com/qixing-jk/all-api-hub/issues/1183)) ([a522c08](https://github.com/qixing-jk/all-api-hub/commit/a522c082b260068287b452ee3c1660f0a4bf4891))

## [3.52.0](https://github.com/qixing-jk/all-api-hub/compare/v3.51.0...v3.52.0) (2026-07-13)


### Features

* **account:** guide auto-detect fallback paths ([#1162](https://github.com/qixing-jk/all-api-hub/issues/1162)) ([96f0326](https://github.com/qixing-jk/all-api-hub/commit/96f032692e43db119ebe1c3cfa5e6f7ef45d8e27))
* **api-credentials:** use natural expiry date picker ([#1165](https://github.com/qixing-jk/all-api-hub/issues/1165)) ([3dcf06b](https://github.com/qixing-jk/all-api-hub/commit/3dcf06bf5d63c35764da01da2b0078a4a2343277))
* **kilocode:** add Kilo Code 7.x settings export ([#1170](https://github.com/qixing-jk/all-api-hub/issues/1170)) ([ffa4da7](https://github.com/qixing-jk/all-api-hub/commit/ffa4da7332e15c0f540b76405605d0568b85b41a))
* **model-list:** add metadata-backed capability filters and badges ([#1167](https://github.com/qixing-jk/all-api-hub/issues/1167)) ([2adb937](https://github.com/qixing-jk/all-api-hub/commit/2adb937a8429c7a1b9a40cca1ce6e04ed3c95814))
* **site-announcements:** support New API structured notices ([#1153](https://github.com/qixing-jk/all-api-hub/issues/1153)) ([169c812](https://github.com/qixing-jk/all-api-hub/commit/169c8129c4bf8b46b509847f2352eab323a2ee4b))
* **sponsors:** add v5 catalog visibility controls ([#1148](https://github.com/qixing-jk/all-api-hub/issues/1148)) ([88c188c](https://github.com/qixing-jk/all-api-hub/commit/88c188ca5fb393c41c204f3f08088f237554f924))


### Bug Fixes

* **background:** close completed composite temp windows ([#1173](https://github.com/qixing-jk/all-api-hub/issues/1173)) ([ede25cc](https://github.com/qixing-jk/all-api-hub/commit/ede25ccd3ce9166b5aebdcb18d2323e90663687b))
* **feedback:** prefill site support extension version ([a4e29c5](https://github.com/qixing-jk/all-api-hub/commit/a4e29c57a677294ed46ff47b77982c15b831d8ae))
* **key-management:** prefill auto token name ([#1151](https://github.com/qixing-jk/all-api-hub/issues/1151)) ([7b19d0a](https://github.com/qixing-jk/all-api-hub/commit/7b19d0a21baa2a37923bd8e73db27fbb7a3e7c67))
* **key-management:** stabilize New API duplicate channel checks ([#1146](https://github.com/qixing-jk/all-api-hub/issues/1146)) ([621e4fb](https://github.com/qixing-jk/all-api-hub/commit/621e4fb6eb394f2d4a1960faffb712415623df7f))
* **runtime-messaging:** retry typed message sends ([#1142](https://github.com/qixing-jk/all-api-hub/issues/1142)) ([9b3e338](https://github.com/qixing-jk/all-api-hub/commit/9b3e338d73fcbbca8420f318b20f6fd50ff62106))
* **sponsors:** prioritize fallback actions ([#1147](https://github.com/qixing-jk/all-api-hub/issues/1147)) ([6f315d4](https://github.com/qixing-jk/all-api-hub/commit/6f315d4ab4aa6a6d730426c182da4b83481fc0f2))
* **ui:** prevent modal select interactions from closing dialog ([#1154](https://github.com/qixing-jk/all-api-hub/issues/1154)) ([f68578c](https://github.com/qixing-jk/all-api-hub/commit/f68578cf0479f37940269951d8ff674e3df35438))
* **updates:** clarify store rollout pending state ([#1145](https://github.com/qixing-jk/all-api-hub/issues/1145)) ([1d4e512](https://github.com/qixing-jk/all-api-hub/commit/1d4e512e76fc0732a6aab04c54247e4579b554e4))
* **webdav:** encode move destination headers ([#1144](https://github.com/qixing-jk/all-api-hub/issues/1144)) ([356fd2a](https://github.com/qixing-jk/all-api-hub/commit/356fd2adc987b6de073b39bb2d2cb1420f11d0a8))

## [3.51.0](https://github.com/qixing-jk/all-api-hub/compare/v3.50.0...v3.51.0) (2026-07-06)


### Features

* **auto-checkin:** add external check-in actions ([#1127](https://github.com/qixing-jk/all-api-hub/issues/1127)) ([13f62a5](https://github.com/qixing-jk/all-api-hub/commit/13f62a5b1c9ddad16f73af5e5eccf1638f80df43))
* **i18n:** add Latin American Spanish locale ([#1129](https://github.com/qixing-jk/all-api-hub/issues/1129)) ([60dbdd1](https://github.com/qixing-jk/all-api-hub/commit/60dbdd17ec1c1648639e92bf6c1eb4eb2ab840db))
* **import-export:** support append backup imports ([#1110](https://github.com/qixing-jk/all-api-hub/issues/1110)) ([58da549](https://github.com/qixing-jk/all-api-hub/commit/58da549f527be0b9416f63c6ae1c144fa174901b))
* **managed-sites:** list claude code hub providers ([#1114](https://github.com/qixing-jk/all-api-hub/issues/1114)) ([095e07d](https://github.com/qixing-jk/all-api-hub/commit/095e07d1e9e2b6b919df0eaab0aea006cbd1f31f))
* **sharedchat:** support service credential management ([#1117](https://github.com/qixing-jk/all-api-hub/issues/1117)) ([c4b01d7](https://github.com/qixing-jk/all-api-hub/commit/c4b01d792279645019ec96209db34fefec58d132))
* **sub2api:** support account usage stats ([#1115](https://github.com/qixing-jk/all-api-hub/issues/1115)) ([c1ab67c](https://github.com/qixing-jk/all-api-hub/commit/c1ab67c42229fe2231494b5881f8d684960b15f6))
* **voapi-v2:** add account adapter ([#1135](https://github.com/qixing-jk/all-api-hub/issues/1135)) ([4ef352e](https://github.com/qixing-jk/all-api-hub/commit/4ef352e9dd35d23e8317b3b53b3b19ac4fea9bd9))


### Bug Fixes

* **api-transport:** skip temp window for backend 403 errors ([#1116](https://github.com/qixing-jk/all-api-hub/issues/1116)) ([470459d](https://github.com/qixing-jk/all-api-hub/commit/470459de23ce63b12acca1ebb599106631f517b4))
* **auto-checkin:** limit concurrent account checkins ([#1137](https://github.com/qixing-jk/all-api-hub/issues/1137)) ([44222ee](https://github.com/qixing-jk/all-api-hub/commit/44222ee0f570d1b4f49cbd123eafbe69dd8a490f))
* **checkin:** guard unsafe temp-window fallbacks ([#1136](https://github.com/qixing-jk/all-api-hub/issues/1136)) ([a3c66b9](https://github.com/qixing-jk/all-api-hub/commit/a3c66b909ad75e7945671255f89db12e7b042d66))
* **managed-site-channels:** distinguish empty table states ([#1113](https://github.com/qixing-jk/all-api-hub/issues/1113)) ([1f4bad5](https://github.com/qixing-jk/all-api-hub/commit/1f4bad5d35c84d08783a100c4f191f7baed4c63e))
* **managed-sites:** allow cancelling channel refresh ([#1112](https://github.com/qixing-jk/all-api-hub/issues/1112)) ([db88dd9](https://github.com/qixing-jk/all-api-hub/commit/db88dd95df600a8826bd42733a788db6ea55252f))
* **new-api:** stabilize channel update flows ([#1128](https://github.com/qixing-jk/all-api-hub/issues/1128)) ([468a2db](https://github.com/qixing-jk/all-api-hub/commit/468a2db0505d02d2621dba366d321fa7fb3e6ac4))

## [3.50.0](https://github.com/qixing-jk/all-api-hub/compare/v3.49.1...v3.50.0) (2026-07-01)


### Features

* **account:** import accounts from browser bookmarks ([#1106](https://github.com/qixing-jk/all-api-hub/issues/1106)) ([740feb2](https://github.com/qixing-jk/all-api-hub/commit/740feb2814c7690e2eca8aa11750f1d75d35654e))
* **account:** show site type in account rows ([#1096](https://github.com/qixing-jk/all-api-hub/issues/1096)) ([2e6142d](https://github.com/qixing-jk/all-api-hub/commit/2e6142dae36c2d0298561834cca692ee2f155d3c))


### Bug Fixes

* **account:** clarify check-in status settings ([#1101](https://github.com/qixing-jk/all-api-hub/issues/1101)) ([6567ecc](https://github.com/qixing-jk/all-api-hub/commit/6567ecc0c4f9eaada7003a9e9a77595e5c2b8fe0))
* **account:** disable AIHubMix built-in check-in ([#1102](https://github.com/qixing-jk/all-api-hub/issues/1102)) ([73e33e1](https://github.com/qixing-jk/all-api-hub/commit/73e33e1c032d50becde5f5c8a071ecb79a436ad2))
* **api-credentials:** export profile credentials without account context ([#1105](https://github.com/qixing-jk/all-api-hub/issues/1105)) ([d9902ed](https://github.com/qixing-jk/all-api-hub/commit/d9902edbcec5b96f73311d833f7ff9b69abff213))
* **managed-sites:** stabilize real-site channel flow ([#1107](https://github.com/qixing-jk/all-api-hub/issues/1107)) ([f09c2ec](https://github.com/qixing-jk/all-api-hub/commit/f09c2ec7c4c22d28a7bcf18b386a3ea54854cc18))
* **onboarding:** group permission intro separately ([#1108](https://github.com/qixing-jk/all-api-hub/issues/1108)) ([3f610af](https://github.com/qixing-jk/all-api-hub/commit/3f610af8f4057c71f3c25be1e8fba657464a2b40))
* **settings:** prevent stale preference update failures ([#1090](https://github.com/qixing-jk/all-api-hub/issues/1090)) ([d22e2f3](https://github.com/qixing-jk/all-api-hub/commit/d22e2f3c9820fc53699d9bb563c810fbf48e2e30))

## [3.49.1](https://github.com/qixing-jk/all-api-hub/compare/v3.49.0...v3.49.1) (2026-06-27)


### Bug Fixes

* **site-detection:** recognize more white-label Sub2API sites when adding an account ([#1074](https://github.com/qixing-jk/all-api-hub/issues/1074)) ([6003423](https://github.com/qixing-jk/all-api-hub/commit/600342311ece261c1627274e16b58c8acd300983))
* **ui:** keep searchable selects stable when option labels contain quotes, backslashes, or similar characters ([#1076](https://github.com/qixing-jk/all-api-hub/issues/1076)) ([6f1e3eb](https://github.com/qixing-jk/all-api-hub/commit/6f1e3eb064049d6aae1540b9e1115a78bb61e656))

## [3.49.0](https://github.com/qixing-jk/all-api-hub/compare/v3.48.0...v3.49.0) (2026-06-26)


### Features

* **api-credentials:** add expiration metadata ([#1051](https://github.com/qixing-jk/all-api-hub/issues/1051)) ([b2524c5](https://github.com/qixing-jk/all-api-hub/commit/b2524c578ca4719e16727088057ab510c27a6d22))
* **checkin:** fallback through native page checkin ([#1032](https://github.com/qixing-jk/all-api-hub/issues/1032)) ([adc04e7](https://github.com/qixing-jk/all-api-hub/commit/adc04e77b4eb781087cd080a0cd0ac9a6127d7f6))
* **key-management:** align auto-created key names during repair ([#1056](https://github.com/qixing-jk/all-api-hub/issues/1056)) ([fe4bc74](https://github.com/qixing-jk/all-api-hub/commit/fe4bc74bd5ee1aedfc291f21ca31b011826e965d))
* **key-management:** verify account token APIs ([#1045](https://github.com/qixing-jk/all-api-hub/issues/1045)) ([77844ae](https://github.com/qixing-jk/all-api-hub/commit/77844ae0bbb02dac55ee534884ee1b2fee90fab7))
* **settings:** open options page from toolbar action ([#1058](https://github.com/qixing-jk/all-api-hub/issues/1058)) ([831876e](https://github.com/qixing-jk/all-api-hub/commit/831876ecc9e868598ccd9874ea54f8272b8b1a7b))
* **verification:** support aborting model verification flows ([#1049](https://github.com/qixing-jk/all-api-hub/issues/1049)) ([333735f](https://github.com/qixing-jk/all-api-hub/commit/333735f3cf70878ab0bb9ab8fd3e8d969b65b5c1))
* **web-ai-api-check:** add custom key cleanup regex ([#1071](https://github.com/qixing-jk/all-api-hub/issues/1071)) ([df21f20](https://github.com/qixing-jk/all-api-hub/commit/df21f20ce8896ff408f218ea545fb27caaea7993))
* **web-ai-api-check:** add optional save metadata fields ([#1053](https://github.com/qixing-jk/all-api-hub/issues/1053)) ([19d901f](https://github.com/qixing-jk/all-api-hub/commit/19d901f171542b47cf75cf4c7da04ed8fa234bd5))
* **web-ai-api-check:** clean obfuscated API keys ([#1070](https://github.com/qixing-jk/all-api-hub/issues/1070)) ([f41eee8](https://github.com/qixing-jk/all-api-hub/commit/f41eee8376dcaac1c25729a9f067bbc439bcc0ed))
* **web-ai-api-check:** persist pre-save verification history ([#1068](https://github.com/qixing-jk/all-api-hub/issues/1068)) ([5893527](https://github.com/qixing-jk/all-api-hub/commit/5893527cb2d66958ab66315ceb63d52ef8f7f427))
* **web-ai-api-check:** remember base url history ([#1034](https://github.com/qixing-jk/all-api-hub/issues/1034)) ([916ebe7](https://github.com/qixing-jk/all-api-hub/commit/916ebe718e8cd39b24ec670dd616898c3f87711a))


### Bug Fixes

* **account:** clarify check-in setting behavior ([#1066](https://github.com/qixing-jk/all-api-hub/issues/1066)) ([bc40458](https://github.com/qixing-jk/all-api-hub/commit/bc4045805ac0f0aa61830182dae7cc9c2a49ad4b))
* **account:** expose auth method help tooltip ([#1046](https://github.com/qixing-jk/all-api-hub/issues/1046)) ([e3edf7f](https://github.com/qixing-jk/all-api-hub/commit/e3edf7fcb37e3f0343a54439f3c1727f4ebe2c96))
* **accounts:** use group-aware default token names ([#1050](https://github.com/qixing-jk/all-api-hub/issues/1050)) ([e74122c](https://github.com/qixing-jk/all-api-hub/commit/e74122c0640a6f7bae23b75d1f4a360ca4ce89ef))
* address Sub2API repair layout and content fetch signals ([#1060](https://github.com/qixing-jk/all-api-hub/issues/1060)) ([f3b1826](https://github.com/qixing-jk/all-api-hub/commit/f3b18263b2464f7647fecacb303fde2500891c66))
* **key-management:** allow cancelling key repair checks ([#1041](https://github.com/qixing-jk/all-api-hub/issues/1041)) ([9b6bda9](https://github.com/qixing-jk/all-api-hub/commit/9b6bda9a1cf57880299aa4eccba01b57a4c738b8))
* **key-management:** terminalize stale repair history ([#1043](https://github.com/qixing-jk/all-api-hub/issues/1043)) ([4b5fb4c](https://github.com/qixing-jk/all-api-hub/commit/4b5fb4c2f6c1b8809ac5c1248529e70dc9433514))
* **model-list:** align custom key prefill with group defaults ([#1052](https://github.com/qixing-jk/all-api-hub/issues/1052)) ([06b55fe](https://github.com/qixing-jk/all-api-hub/commit/06b55fe50a7be9fbf6f912628491099f99ec98ad))
* **options:** preserve search input home end keys ([#1059](https://github.com/qixing-jk/all-api-hub/issues/1059)) ([11bde8d](https://github.com/qixing-jk/all-api-hub/commit/11bde8df0d76e1536501938b7c730c7753fa8c0c))
* **web-ai-api-check:** preserve credentials on empty extraction ([#1069](https://github.com/qixing-jk/all-api-hub/issues/1069)) ([d4c0ac6](https://github.com/qixing-jk/all-api-hub/commit/d4c0ac64a41bd85dc55788071543a60620ae35a3))

## [3.48.0](https://github.com/qixing-jk/all-api-hub/compare/v3.47.0...v3.48.0) (2026-06-23)


### Features

* **key-management:** batch save keys to api credentials ([#989](https://github.com/qixing-jk/all-api-hub/issues/989)) ([520249d](https://github.com/qixing-jk/all-api-hub/commit/520249df9ac50f4aff0fa0218de97c36d6027318))
* **model-list:** filter and sort by verification results ([#1027](https://github.com/qixing-jk/all-api-hub/issues/1027)) ([cce8914](https://github.com/qixing-jk/all-api-hub/commit/cce89140ef023a89ce7da318de84a3b4b392a82f))
* **model-sync:** add per-channel timeout ([#1022](https://github.com/qixing-jk/all-api-hub/issues/1022)) ([78b027c](https://github.com/qixing-jk/all-api-hub/commit/78b027cd9bbff2adaaf7b2277e2fbfb03de5cecc))
* **updates:** support browser store update checks ([#1010](https://github.com/qixing-jk/all-api-hub/issues/1010)) ([f63db80](https://github.com/qixing-jk/all-api-hub/commit/f63db809f9c5dc09d7893034dd26eb32b09a5634))
* **web-ai-api-check:** allow cancelling availability tests and show API keys by default ([#1031](https://github.com/qixing-jk/all-api-hub/issues/1031)) ([6d771f5](https://github.com/qixing-jk/all-api-hub/commit/6d771f58e7ebad7bc39187f1786650d672a20349))


### Bug Fixes

* **account:** add failure diagnostics analytics ([#1020](https://github.com/qixing-jk/all-api-hub/issues/1020)) ([4a7fba5](https://github.com/qixing-jk/all-api-hub/commit/4a7fba510a9d3da5d2c3b464f07cfacaef26b26b))
* **account:** reflect post-save refresh updates ([#1033](https://github.com/qixing-jk/all-api-hub/issues/1033)) ([e24b5e8](https://github.com/qixing-jk/all-api-hub/commit/e24b5e8cb1208ecc93a113878762656c66989cba))
* **accounts:** preserve cookie session for key management ([#1023](https://github.com/qixing-jk/all-api-hub/issues/1023)) ([d80e7f4](https://github.com/qixing-jk/all-api-hub/commit/d80e7f414725fed25d3aa15ac1d266b17f792427))
* **analytics:** capture background events directly ([#1028](https://github.com/qixing-jk/all-api-hub/issues/1028)) ([85c06fd](https://github.com/qixing-jk/all-api-hub/commit/85c06fd91cf7401a097965c6eac5d84cbfbc062e))
* **analytics:** summarize sponsor recommendation impressions ([#1026](https://github.com/qixing-jk/all-api-hub/issues/1026)) ([d385645](https://github.com/qixing-jk/all-api-hub/commit/d385645c048b756755e3ece114a8c1636d861a73))
* **api-profiles:** clarify credential library guidance ([#986](https://github.com/qixing-jk/all-api-hub/issues/986)) ([2f122a1](https://github.com/qixing-jk/all-api-hub/commit/2f122a1ed172a056e4dfc6d8eae715bafacf9560))
* **model-sync:** avoid duplicate throttling and poll progress ([#1018](https://github.com/qixing-jk/all-api-hub/issues/1018)) ([a4a1d2c](https://github.com/qixing-jk/all-api-hub/commit/a4a1d2cec06a5b0d050f9e8618fe8380285936fe))
* **model-sync:** guide disabled auto sync setup ([#1029](https://github.com/qixing-jk/all-api-hub/issues/1029)) ([3faf4f6](https://github.com/qixing-jk/all-api-hub/commit/3faf4f6ca03b35380fdcfaac9a6190f377e88ebd))
* **runtime:** translate model sync runtime errors ([#1016](https://github.com/qixing-jk/all-api-hub/issues/1016)) ([8e4990a](https://github.com/qixing-jk/all-api-hub/commit/8e4990acd5e19c820c54524bc0afcbc0dc5374b1))
* **webdav:** probe collection connections with propfind ([#982](https://github.com/qixing-jk/all-api-hub/issues/982)) ([b3bb4cd](https://github.com/qixing-jk/all-api-hub/commit/b3bb4cd34c85fee34ff7e2edc6d306502008afd4))

## [3.47.0](https://github.com/qixing-jk/all-api-hub/compare/v3.46.0...v3.47.0) (2026-06-16)


### Features

* **model-list:** add price comparison shortcut ([#977](https://github.com/qixing-jk/all-api-hub/issues/977)) ([2c02225](https://github.com/qixing-jk/all-api-hub/commit/2c02225de81311db55632ed60be699c97de1f572))
* **model-list:** compare all Sub2API keys ([#973](https://github.com/qixing-jk/all-api-hub/issues/973)) ([efb3d00](https://github.com/qixing-jk/all-api-hub/commit/efb3d00d521cb781345218dc18fa351d16ae7c2d))
* **model-list:** load Sub2API runtime models with estimated pricing ([#968](https://github.com/qixing-jk/all-api-hub/issues/968)) ([a465862](https://github.com/qixing-jk/all-api-hub/commit/a46586284e7badbf21aebae16178f6cc4fcde710))
* **model-list:** show group count badges ([#972](https://github.com/qixing-jk/all-api-hub/issues/972)) ([9661c52](https://github.com/qixing-jk/all-api-hub/commit/9661c526ea34c0e5231ea311e12559632f707e09))
* **navigation:** link account keys and models ([#971](https://github.com/qixing-jk/all-api-hub/issues/971)) ([550e4f7](https://github.com/qixing-jk/all-api-hub/commit/550e4f7bd2b8ea942a354080a565516a491319a6))


### Bug Fixes

* **account:** allow string user ids ([#966](https://github.com/qixing-jk/all-api-hub/issues/966)) ([a1e4064](https://github.com/qixing-jk/all-api-hub/commit/a1e40646e315b2223f8ae239e5e15ac7c05ed46e))
* **account:** defer post-save data refresh ([#975](https://github.com/qixing-jk/all-api-hub/issues/975)) ([861dd8c](https://github.com/qixing-jk/all-api-hub/commit/861dd8c08702d91e8dd600b4a0ab10337ed5b2a0))
* **model-list:** align navigation labels ([d5a5c06](https://github.com/qixing-jk/all-api-hub/commit/d5a5c06c447062f565e50459e4b7cad66f0500aa))
* **model-list:** improve model verification key guidance ([#970](https://github.com/qixing-jk/all-api-hub/issues/970)) ([8db484a](https://github.com/qixing-jk/all-api-hub/commit/8db484a526e4a30f91b89a71e9d3853a69573dec))
* **model-list:** show groups for compatible model keys ([da33de6](https://github.com/qixing-jk/all-api-hub/commit/da33de62974055a13d4d3e97171e61dbe1f922e0))
* **ui:** split root crash recovery guidance ([#969](https://github.com/qixing-jk/all-api-hub/issues/969)) ([04298e1](https://github.com/qixing-jk/all-api-hub/commit/04298e18f05fc373390590f09b07bd7be8ba8e8f))

## [3.46.0](https://github.com/qixing-jk/all-api-hub/compare/v3.45.0...v3.46.0) (2026-06-13)


### Features

* **feedback:** add language request entry points ([#961](https://github.com/qixing-jk/all-api-hub/issues/961)) ([b1e9db8](https://github.com/qixing-jk/all-api-hub/commit/b1e9db874a2e38c2840ff10e54762ffa2b571f2c))
* **key-management:** audit group key coverage ([#958](https://github.com/qixing-jk/all-api-hub/issues/958)) ([0821f13](https://github.com/qixing-jk/all-api-hub/commit/0821f13d902f9c723aead90202066b10c6d7c5de))
* **key-management:** batch import keys to CLIProxyAPI ([#959](https://github.com/qixing-jk/all-api-hub/issues/959)) ([51e84e2](https://github.com/qixing-jk/all-api-hub/commit/51e84e20bececb80102348a2d5938add82f3776e))
* **popup:** guide interrupted auto-detect to sidebar ([#962](https://github.com/qixing-jk/all-api-hub/issues/962)) ([e08d923](https://github.com/qixing-jk/all-api-hub/commit/e08d923f25dbb060c01e278d8290857f69016bc9))
* **sponsors:** migrate sponsor catalog to v4 ([#960](https://github.com/qixing-jk/all-api-hub/issues/960)) ([f002fcf](https://github.com/qixing-jk/all-api-hub/commit/f002fcf902a1a80f4155047ddeff2717556af1ef))


### Bug Fixes

* **key-management:** clarify Sub2API repair skip reason ([14730e4](https://github.com/qixing-jk/all-api-hub/commit/14730e4fe9f39b34eca2d5474a77dcc25fbaf7e1))
* **model-list:** restore per-row model actions ([#949](https://github.com/qixing-jk/all-api-hub/issues/949)) ([6a022e0](https://github.com/qixing-jk/all-api-hub/commit/6a022e0c3f1413b05525c02ec63441788932ce30))
* **settings:** improve setup guidance destinations ([#950](https://github.com/qixing-jk/all-api-hub/issues/950)) ([c81e312](https://github.com/qixing-jk/all-api-hub/commit/c81e312267bb79f57760a2ae4c037a124dd11219))
* **sub2api:** enforce adapter identity overrides ([#932](https://github.com/qixing-jk/all-api-hub/issues/932)) ([1b22c96](https://github.com/qixing-jk/all-api-hub/commit/1b22c966af3c28853a3d3357666e44482863f9f7))
* **sub2api:** stabilize key secret and lifecycle flows ([#935](https://github.com/qixing-jk/all-api-hub/issues/935)) ([1e4d90e](https://github.com/qixing-jk/all-api-hub/commit/1e4d90ef8999c04240067327324aa7c5d2908542))
* **webdav:** avoid hidden temp backup names ([#956](https://github.com/qixing-jk/all-api-hub/issues/956)) ([1e7d9c8](https://github.com/qixing-jk/all-api-hub/commit/1e7d9c8d2452a445d436ff003687b33bf3ce896c))
* **webdav:** persist dirty settings before testing ([#957](https://github.com/qixing-jk/all-api-hub/issues/957)) ([4e0d988](https://github.com/qixing-jk/all-api-hub/commit/4e0d9883f5b7dd432ee86ffa1f03e0d36bf1997f))

## [3.45.0](https://github.com/qixing-jk/all-api-hub/compare/v3.44.0...v3.45.0) (2026-06-08)


### Features

* **account-management:** allow clearing account list sort ([#928](https://github.com/qixing-jk/all-api-hub/issues/928)) ([96c3591](https://github.com/qixing-jk/all-api-hub/commit/96c359194bb0c793dd062222232f45b97f0068aa))
* **product-announcements:** add product risk notice channel ([#925](https://github.com/qixing-jk/all-api-hub/issues/925)) ([67d8350](https://github.com/qixing-jk/all-api-hub/commit/67d8350d80b60ad5b7e7cfd2740269d0c743cc1c))
* **updates:** gate changelog auto-open by published index ([#927](https://github.com/qixing-jk/all-api-hub/issues/927)) ([3077242](https://github.com/qixing-jk/all-api-hub/commit/3077242ff535d9c5d89ef4184644a761b91bf972))


### Bug Fixes

* **account:** prioritize matched open tabs before user sort ([#929](https://github.com/qixing-jk/all-api-hub/issues/929)) ([a0e6fe3](https://github.com/qixing-jk/all-api-hub/commit/a0e6fe3076d0d3b6428a7050c84dbbf31325f03a))
* **e2e:** stabilize low Chrome compatibility checks ([#922](https://github.com/qixing-jk/all-api-hub/issues/922)) ([98b4533](https://github.com/qixing-jk/all-api-hub/commit/98b45335b34dcad534c976b3027b81e1b8174363))
* **toast:** prevent duplicate notifications in dialogs ([#931](https://github.com/qixing-jk/all-api-hub/issues/931)) ([9e67b10](https://github.com/qixing-jk/all-api-hub/commit/9e67b10d4d21a1638ee07bdbc34e2c0eb36cb965))
* **updates:** read changelog index from gh-pages ([#933](https://github.com/qixing-jk/all-api-hub/issues/933)) ([aba545d](https://github.com/qixing-jk/all-api-hub/commit/aba545d1045230070fe5350eb8c72bdc8ab8f871))

## [3.44.0](https://github.com/qixing-jk/all-api-hub/compare/v3.43.0...v3.44.0) (2026-06-05)


### Features

* **options-overview:** own permissions onboarding ([#917](https://github.com/qixing-jk/all-api-hub/issues/917)) ([8fbe700](https://github.com/qixing-jk/all-api-hub/commit/8fbe7008c2305cffcaf5998f5c2a1a388ad3ebbe))
* **options:** add overview dashboard ([#915](https://github.com/qixing-jk/all-api-hub/issues/915)) ([24ddf89](https://github.com/qixing-jk/all-api-hub/commit/24ddf8917690bb83ab77667c6900da5ac5e25a6c))


### Bug Fixes

* **api-credentials:** clarify add credential CTA ([f7bd179](https://github.com/qixing-jk/all-api-hub/commit/f7bd179d9ba5379136a379597464f72c4406ba11))
* **e2e:** force modern headless for Chrome compat runs ([bb14575](https://github.com/qixing-jk/all-api-hub/commit/bb1457546d59f0ba076fcd03d1b45add67f0135c))
* **options:** let overview automation yield page scroll ([d1ddfb3](https://github.com/qixing-jk/all-api-hub/commit/d1ddfb303d12b8fd17b4996ddeb72a705c20ab01))
* **popup:** stack api credential money stats ([e752a98](https://github.com/qixing-jk/all-api-hub/commit/e752a98d02fef9a62175ddfe0bce19d98fa76bb9))
* **runtime-messaging:** use callback-based extension transport ([#919](https://github.com/qixing-jk/all-api-hub/issues/919)) ([f264124](https://github.com/qixing-jk/all-api-hub/commit/f264124842cc4918614c5aec18bbd23a97f866b4))
* **sponsors:** keep dev recommendations visible ([#907](https://github.com/qixing-jk/all-api-hub/issues/907)) ([1dad176](https://github.com/qixing-jk/all-api-hub/commit/1dad17670d66650993182c3c5065573615850b0b))
* **webdav:** retry cstcloud overwrite moves ([#921](https://github.com/qixing-jk/all-api-hub/issues/921)) ([2b16f96](https://github.com/qixing-jk/all-api-hub/commit/2b16f96a0f3d92510f8e3dab18dee96920865a07))
* **webdav:** support Nutstore overwrite uploads ([#914](https://github.com/qixing-jk/all-api-hub/issues/914)) ([7ce3f8b](https://github.com/qixing-jk/all-api-hub/commit/7ce3f8beb657239c52498c546c43c508abeab512))

## [3.43.0](https://github.com/qixing-jk/all-api-hub/compare/v3.42.0...v3.43.0) (2026-06-02)


### Features

* Support site-specific string account identities ([#890](https://github.com/qixing-jk/all-api-hub/issues/890)) ([b55a9a1](https://github.com/qixing-jk/all-api-hub/commit/b55a9a19e8c925ee85e5da201868350f8562468e))


### Bug Fixes

* **account-dialog:** import cookies from source tab ([#894](https://github.com/qixing-jk/all-api-hub/issues/894)) ([c8dcfa8](https://github.com/qixing-jk/all-api-hub/commit/c8dcfa8b55cc5483458d90fac96712821e07dbbf))
* **aihubmix:** skip default key prompt when token exists ([#892](https://github.com/qixing-jk/all-api-hub/issues/892)) ([4df322e](https://github.com/qixing-jk/all-api-hub/commit/4df322e4d6915fa1e82bc3ef394ebeaa4a0d098b))
* **autodetect:** avoid minimizing popup-launched temp windows ([#901](https://github.com/qixing-jk/all-api-hub/issues/901)) ([31e8ec7](https://github.com/qixing-jk/all-api-hub/commit/31e8ec709e2dc74e4fe3c1e455d3eb22b0d7a608))
* **content:** initialize i18n for content UI ([#897](https://github.com/qixing-jk/all-api-hub/issues/897)) ([836ca8a](https://github.com/qixing-jk/all-api-hub/commit/836ca8aeffcbb46ad8987c9c11937031a117cb23))
* **cookie-auth:** restore scoped 401 temp-window fallback ([#895](https://github.com/qixing-jk/all-api-hub/issues/895)) ([2e28184](https://github.com/qixing-jk/all-api-hub/commit/2e281841dcfe08197fbf83b1f3ab1a4d30ae4c4e))
* Fix account dialog current-tab title prefill ([#898](https://github.com/qixing-jk/all-api-hub/issues/898)) ([75dbe9a](https://github.com/qixing-jk/all-api-hub/commit/75dbe9adaba0482b750b78ffb5ec4e6c88d009c4))
* Fix AIHubMix duplicate site detection ([#896](https://github.com/qixing-jk/all-api-hub/issues/896)) ([bd675e9](https://github.com/qixing-jk/all-api-hub/commit/bd675e9238076d04742ba564abae77774bda11fa))
* **model-list:** wait for created compatible keys to appear ([707055a](https://github.com/qixing-jk/all-api-hub/commit/707055a4c2813de6601b6e4612331fbeaac7505b))

## [3.42.0](https://github.com/qixing-jk/all-api-hub/compare/v3.41.1...v3.42.0) (2026-05-31)


### Features

* **account-dialog:** Default AnyRouter account auth to Cookie by URL ([#865](https://github.com/qixing-jk/all-api-hub/issues/865)) ([c81aa3a](https://github.com/qixing-jk/all-api-hub/commit/c81aa3a6bb75e7735863cb3f37f661606ff53b50))
* **account-dialog:** introduce cookie auth permission recommendation ([#867](https://github.com/qixing-jk/all-api-hub/issues/867)) ([9843294](https://github.com/qixing-jk/all-api-hub/commit/98432949fed0c548153ba8c4c1b51afe53196cf7))
* **account:** add duplicate warning opt-out action ([#861](https://github.com/qixing-jk/all-api-hub/issues/861)) ([9968ba7](https://github.com/qixing-jk/all-api-hub/commit/9968ba746aea7bff562df3f7e774ef9e6d9a147a))
* **analytics:** add privacy-aware product analytics state ([#870](https://github.com/qixing-jk/all-api-hub/issues/870)) ([ece4987](https://github.com/qixing-jk/all-api-hub/commit/ece4987aceeb5a26b98170b17eaa79fbbbe4eb88))
* **analytics:** expand product diagnostics telemetry ([#881](https://github.com/qixing-jk/all-api-hub/issues/881)) ([d7ebf41](https://github.com/qixing-jk/all-api-hub/commit/d7ebf4180447268d86c5dd2b1c4dd662568084ab))
* **analytics:** improve account auto-detect and auto-checkin telemetry ([#875](https://github.com/qixing-jk/all-api-hub/issues/875)) ([5327ab5](https://github.com/qixing-jk/all-api-hub/commit/5327ab5d545de1c817ef97b05c1ed6b6bf4f2cb1))
* **api-check:** enhance Web AI API auto-detection ([#876](https://github.com/qixing-jk/all-api-hub/issues/876)) ([3fc6e94](https://github.com/qixing-jk/all-api-hub/commit/3fc6e9433a1e620d44a008f4503aae274c0a328d))
* **content:** detect selected text on pointer release ([#877](https://github.com/qixing-jk/all-api-hub/issues/877)) ([fdd958d](https://github.com/qixing-jk/all-api-hub/commit/fdd958dd2a0c76813e5593d33fcfbeec688259f6))
* Improve product analytics failure diagnostics ([#874](https://github.com/qixing-jk/all-api-hub/issues/874)) ([fa99269](https://github.com/qixing-jk/all-api-hub/commit/fa99269d2840b22d215823b4a3856ea4a8133d54))
* **key-management:** save one-time API keys to credential profiles ([#864](https://github.com/qixing-jk/all-api-hub/issues/864)) ([09c5909](https://github.com/qixing-jk/all-api-hub/commit/09c5909872f8ff14f63e8a7d7c2c4e790c711897))


### Bug Fixes

* **account:** add slow detection reload recovery ([#868](https://github.com/qixing-jk/all-api-hub/issues/868)) ([d869669](https://github.com/qixing-jk/all-api-hub/commit/d869669f6dd862a0ae9f4fcba1c524faf5865d63))
* Fix WebDAV backup replacement recovery ([#883](https://github.com/qixing-jk/all-api-hub/issues/883)) ([42bb4aa](https://github.com/qixing-jk/all-api-hub/commit/42bb4aa115f4728057bc73bf7bfe8485879d4942))
* **key-management:** use destructive dialog for token deletion ([97098a0](https://github.com/qixing-jk/all-api-hub/commit/97098a0a49885d046eee41db47e4d9c509efd95e))
* **new-api:** support themed web routes ([#882](https://github.com/qixing-jk/all-api-hub/issues/882)) ([1038350](https://github.com/qixing-jk/all-api-hub/commit/1038350cb7bacb4b2e8aa158527440f7b6761d93))
* **options:** improve settings search index coverage ([#878](https://github.com/qixing-jk/all-api-hub/issues/878)) ([0f7caac](https://github.com/qixing-jk/all-api-hub/commit/0f7caac406a6eee9eee528863e02b995484a6357))

## [3.41.1](https://github.com/qixing-jk/all-api-hub/compare/v3.41.0...v3.41.1) (2026-05-26)


### Bug Fixes

* **account-dialog:** keep detected check-in prefill ([0977a10](https://github.com/qixing-jk/all-api-hub/commit/0977a10dfa22b4c2b4d1c0b6ad1ce324d112c523))
* **auto-checkin:** allow account quick runs when global schedule is off ([42bb6db](https://github.com/qixing-jk/all-api-hub/commit/42bb6db4d2e7021244d81e2dec2434c85e3db51e))
* **auto-checkin:** prefer incognito Turnstile for access-token accounts ([#860](https://github.com/qixing-jk/all-api-hub/issues/860)) ([f36ee62](https://github.com/qixing-jk/all-api-hub/commit/f36ee62d3773a53bae86e1de3af78dc3866a7f8e))

## [3.41.0](https://github.com/qixing-jk/all-api-hub/compare/v3.40.0...v3.41.0) (2026-05-26)


### Features

* **account:** guide new accounts with sponsor recommendations ([#858](https://github.com/qixing-jk/all-api-hub/issues/858)) ([08c815e](https://github.com/qixing-jk/all-api-hub/commit/08c815eabdd7f2b65b647e32ef1a0d394947360a))
* **accounts:** Support exclude accounts from today income totals ([#852](https://github.com/qixing-jk/all-api-hub/issues/852)) ([378079a](https://github.com/qixing-jk/all-api-hub/commit/378079ac467e796540b77671c1bc4d196b8becdd))
* Add AIHubMix model list support with scoped catalog fallback ([#857](https://github.com/qixing-jk/all-api-hub/issues/857)) ([3698eb9](https://github.com/qixing-jk/all-api-hub/commit/3698eb9c0c9d20fc9f19cfa99894a23f6f75b2d6))
* **balance-history:** show estimated today income ([#855](https://github.com/qixing-jk/all-api-hub/issues/855)) ([20c2e60](https://github.com/qixing-jk/all-api-hub/commit/20c2e60348695f66a6a87a5e8fe2a0eb55c9c2c0))


### Bug Fixes

* **auto-checkin:** add protected verification hint ([a849e34](https://github.com/qixing-jk/all-api-hub/commit/a849e34838b9b7ce75862c27b9df79a449211a59))
* **ui:** make IconButton responsive while preserving shadcn sizing ([c843732](https://github.com/qixing-jk/all-api-hub/commit/c8437323500908679a5e25145aa61ac0c3d4983c))
* **webdav:** prevent deleted accounts from reappearing after sync ([#849](https://github.com/qixing-jk/all-api-hub/issues/849)) ([2403e15](https://github.com/qixing-jk/all-api-hub/commit/2403e1514f01f2f5cb0712e26f77775d3720525d))

## [3.40.0](https://github.com/qixing-jk/all-api-hub/compare/v3.39.0...v3.40.0) (2026-05-19)


### Features

* Disable site announcement auto polling by default ([#842](https://github.com/qixing-jk/all-api-hub/issues/842)) ([a914cb8](https://github.com/qixing-jk/all-api-hub/commit/a914cb840b04545061db5aac54bfafe18659975c))
* **options:** add settings shortcuts to standalone page headers ([#844](https://github.com/qixing-jk/all-api-hub/issues/844)) ([8b4cf19](https://github.com/qixing-jk/all-api-hub/commit/8b4cf19b6fe8455a42cc3c01ba1fa6645381370f))
* **settings:** support custom site announcement polling interval ([#845](https://github.com/qixing-jk/all-api-hub/issues/845)) ([886d31e](https://github.com/qixing-jk/all-api-hub/commit/886d31ea084705ae7e55fc84789806dcd48370d4))
* **site-announcements:** improve site filter sorting and search ([#839](https://github.com/qixing-jk/all-api-hub/issues/839)) ([06dde33](https://github.com/qixing-jk/all-api-hub/commit/06dde33eead84860480b43b5e883cade3126029b))
* **site-announcements:** link polling settings from descriptions ([08e71fd](https://github.com/qixing-jk/all-api-hub/commit/08e71fdf451b305541be91348ccb29b3b0b404ea))


### Bug Fixes

* **settings:** correct usage sync interval search anchor ([edaf6d1](https://github.com/qixing-jk/all-api-hub/commit/edaf6d1a2eb7d46e0e581e7aa2226ba0ccd2262c))
* **site-announcements:** preserve inline html title text ([#840](https://github.com/qixing-jk/all-api-hub/issues/840)) ([57247ea](https://github.com/qixing-jk/all-api-hub/commit/57247ea1b072de895cd17faa5b03bd11ebac276a))
* **site-announcements:** realign polling cooldown after alarm restore ([#837](https://github.com/qixing-jk/all-api-hub/issues/837)) ([8a757e2](https://github.com/qixing-jk/all-api-hub/commit/8a757e242b81731e35e9df20099d27490f9dfe25))
* **site-announcements:** Scope site announcement checks to visible results ([#843](https://github.com/qixing-jk/all-api-hub/issues/843)) ([2c2e940](https://github.com/qixing-jk/all-api-hub/commit/2c2e9408c4b8a684064bcc0b82408fbb8f4fba80))

## [3.39.0](https://github.com/qixing-jk/all-api-hub/compare/v3.38.0...v3.39.0) (2026-05-19)


### Features

* **claude-code-hub:** support provider channel lookup and key reveal ([#830](https://github.com/qixing-jk/all-api-hub/issues/830)) ([33e01a2](https://github.com/qixing-jk/all-api-hub/commit/33e01a281639cfde37a81eadc8fd391c6e577ea9))
* **feedback:** add site support request flow ([6493f21](https://github.com/qixing-jk/all-api-hub/commit/6493f21354dea017638b8a7dc003199f714f124f))
* **i18n:** add Vietnamese app locale support ([#827](https://github.com/qixing-jk/all-api-hub/issues/827)) ([1f5a21a](https://github.com/qixing-jk/all-api-hub/commit/1f5a21a98e11538e998c015a24f0501780179852))
* **navigation:** reorder credential and activity views ([33818ad](https://github.com/qixing-jk/all-api-hub/commit/33818adf2f517beebed1cf948ed048d172daa3e5))
* support v-api site type ([ba6b562](https://github.com/qixing-jk/all-api-hub/commit/ba6b562f8a99695a666f2542e5095f2126c431d8))


### Bug Fixes

* **eslint:** tolerate missing wxt generated config ([00b626e](https://github.com/qixing-jk/all-api-hub/commit/00b626eab3c446d1d1561c2147a13f31befd38d0))
* improve managed-site channel check accuracy ([#832](https://github.com/qixing-jk/all-api-hub/issues/832)) ([e474781](https://github.com/qixing-jk/all-api-hub/commit/e474781a0685213053a659d457717f3ea98564a8))
* **key-management:** improve mobile token card readability ([#831](https://github.com/qixing-jk/all-api-hub/issues/831)) ([379104b](https://github.com/qixing-jk/all-api-hub/commit/379104bc0020201cb736644cf917a6c9eb0eb570))
* **settings:** improve narrow-screen settings controls ([#828](https://github.com/qixing-jk/all-api-hub/issues/828)) ([2ea94b2](https://github.com/qixing-jk/all-api-hub/commit/2ea94b2747bac4745e7788ffdbe76c3043d83f9b))
* **settings:** restore wide card item rows and keep card actions compact on desktop ([38ce954](https://github.com/qixing-jk/all-api-hub/commit/38ce9548cc4e3808fffc6ab151f56f0b39d424a7))
* **tokens:** align optional sk-prefix display and copy behavior ([#835](https://github.com/qixing-jk/all-api-hub/issues/835)) ([87dbabe](https://github.com/qixing-jk/all-api-hub/commit/87dbabefe57390635492f8de638f848b3b9e7348))

## [3.38.0](https://github.com/qixing-jk/all-api-hub/compare/v3.37.0...v3.38.0) (2026-05-16)


### Features

* **accounts:** add foreground post-save token workflow for managed-site setup ([#812](https://github.com/qixing-jk/all-api-hub/issues/812)) ([58c8cb4](https://github.com/qixing-jk/all-api-hub/commit/58c8cb4220e2a33a7765396fc2773a01233870de))
* **accounts:** prompt aihubmix one-time key after save ([#813](https://github.com/qixing-jk/all-api-hub/issues/813)) ([1e82427](https://github.com/qixing-jk/all-api-hub/commit/1e824270f9cbca7209bbea7aed285f6b3ee63c78))
* **aihubmix:** support AIHubMix site ([#809](https://github.com/qixing-jk/all-api-hub/issues/809)) ([6bb9b13](https://github.com/qixing-jk/all-api-hub/commit/6bb9b13edc3a47350181d35e951d5d19ade8d355))
* **analytics:** add privacy-preserving product analytics ([#817](https://github.com/qixing-jk/all-api-hub/issues/817)) ([3190f3b](https://github.com/qixing-jk/all-api-hub/commit/3190f3bff33cab5b4267df17a45f71b041a4d93c))
* **analytics:** expand product analytics coverage for settings and workflows ([#823](https://github.com/qixing-jk/all-api-hub/issues/823)) ([a5c88c5](https://github.com/qixing-jk/all-api-hub/commit/a5c88c5ad828170bf3f74733cdda289c054aeba3))
* expand product analytics coverage across core workflows ([#819](https://github.com/qixing-jk/all-api-hub/issues/819)) ([0d1b44f](https://github.com/qixing-jk/all-api-hub/commit/0d1b44f42e02b32f08d9ea4a45336091f4fcfe98))
* **notifications:** add Feishu, WeCom, DingTalk, and NTFY task channels ([#803](https://github.com/qixing-jk/all-api-hub/issues/803)) ([dc2251d](https://github.com/qixing-jk/all-api-hub/commit/dc2251d48e8c31ea235a1ebe27e04b8c8d888900))
* **notifications:** add Telegram and webhook notification channels ([#802](https://github.com/qixing-jk/all-api-hub/issues/802)) ([0eb8596](https://github.com/qixing-jk/all-api-hub/commit/0eb859672a27820350bf31c82d1beb4353db58b1))
* Site announcements with polling and notifications ([#799](https://github.com/qixing-jk/all-api-hub/issues/799)) ([c3408ab](https://github.com/qixing-jk/all-api-hub/commit/c3408ab712bcd5423b237c8137b25bee672a1752))
* **webdav:** add compact action status alerts ([4c4b535](https://github.com/qixing-jk/all-api-hub/commit/4c4b5357537a6fd3c209bc443b5d9df03b25aa53))
* **webdav:** clarify draft save behavior ([dfa5be3](https://github.com/qixing-jk/all-api-hub/commit/dfa5be3dacc99306a5b8d1132ee82371f6b87d98))
* **webhook:** add URL templating and save-before-test ([#804](https://github.com/qixing-jk/all-api-hub/issues/804)) ([3df7901](https://github.com/qixing-jk/all-api-hub/commit/3df7901997b14c5db315da90e5eaa360c4271993))


### Bug Fixes

* **account-dialog:** show auto-detect actions for invalid manual forms ([b88f6ae](https://github.com/qixing-jk/all-api-hub/commit/b88f6aeeca552553280ac38e643a8e110e790dd7))
* **aihubmix:** canonicalize account URLs ([#811](https://github.com/qixing-jk/all-api-hub/issues/811)) ([fb87132](https://github.com/qixing-jk/all-api-hub/commit/fb87132c515f2b683c760db961af9f6377a80dc6))
* **aihubmix:** normalize managed channel upstream URL ([#814](https://github.com/qixing-jk/all-api-hub/issues/814)) ([5b8cbe5](https://github.com/qixing-jk/all-api-hub/commit/5b8cbe51b5262f99753072e0dcfcdebd88f94211))
* **aihubmix:** route login to console sign-in ([7680dd0](https://github.com/qixing-jk/all-api-hub/commit/7680dd092a4a7ded1e699b99642b39bd16bcea5b))
* **analytics:** make product analytics action completion best effort ([#820](https://github.com/qixing-jk/all-api-hub/issues/820)) ([88bef3a](https://github.com/qixing-jk/all-api-hub/commit/88bef3a5292262e560b7a4c48faaaa936b518af9))
* **auto-checkin:** clarify run result prompts ([130d5f9](https://github.com/qixing-jk/all-api-hub/commit/130d5f9cd750d71d31cfdd745f870e4d58ca09d6)), closes [#821](https://github.com/qixing-jk/all-api-hub/issues/821)
* **content:** read feature preferences via storage wrapper ([3773ad8](https://github.com/qixing-jk/all-api-hub/commit/3773ad89f20b0f7156573faabb037322817e9881))
* Fix AIHubMix console auto-detect origin and current-tab routing ([#815](https://github.com/qixing-jk/all-api-hub/issues/815)) ([3ef71a4](https://github.com/qixing-jk/all-api-hub/commit/3ef71a49d31dc46af75aabe8b9cc52f8a83937b3))
* Fix incognito and current-tab auto-detect fetch context ([#816](https://github.com/qixing-jk/all-api-hub/issues/816)) ([1ea758c](https://github.com/qixing-jk/all-api-hub/commit/1ea758c44574cdd357f3e934e3b4e22b84d31917))
* Prevent content API check UI from triggering page shortcuts ([#822](https://github.com/qixing-jk/all-api-hub/issues/822)) ([0dbde5d](https://github.com/qixing-jk/all-api-hub/commit/0dbde5d3297b9b2d9bb8a1ac1a8de1b4ee52b9a2))
* **webdav:** handle empty backup reads before upload ([d1c0694](https://github.com/qixing-jk/all-api-hub/commit/d1c06944832e11f29024844e7837abaad64ef4e8))
* **webdav:** keep manual actions working after sync now ([110cd08](https://github.com/qixing-jk/all-api-hub/commit/110cd0858e941279a6af1c9d36eb455aff20593c))
* **webdav:** refine upload and import action copy ([06fbf74](https://github.com/qixing-jk/all-api-hub/commit/06fbf74abac14197a115377cec3dec5e569c63fb))
* **webdav:** use setting-specific save toast ([a11660e](https://github.com/qixing-jk/all-api-hub/commit/a11660e97abb0120c2801d907b155d83e03644bd))

## [3.37.0](https://github.com/qixing-jk/all-api-hub/compare/v3.36.0...v3.37.0) (2026-05-07)


### Features

* **account-management:** implement section-based account form layout ([#793](https://github.com/qixing-jk/all-api-hub/issues/793)) ([25a324e](https://github.com/qixing-jk/all-api-hub/commit/25a324ee4e3dac5fb64a2602b981cd29dc8b8850))
* Add scheduled task notification system ([#795](https://github.com/qixing-jk/all-api-hub/issues/795)) ([76189ed](https://github.com/qixing-jk/all-api-hub/commit/76189ed2bd463e0919a5e03a80336f64b0c33e5d))
* **bookmark:** Add current page autofill to bookmark dialog ([#796](https://github.com/qixing-jk/all-api-hub/issues/796)) ([f9dff57](https://github.com/qixing-jk/all-api-hub/commit/f9dff576955983859210a1a57e09d330a530b21e))
* **CompactMultiSelect:** add chip text copy functionality ([3bf76a4](https://github.com/qixing-jk/all-api-hub/commit/3bf76a4c3f103de435e90ed9673e85123b58e7f5))
* **headers:** Refine UI and adjust dimensions ([5a6c4fe](https://github.com/qixing-jk/all-api-hub/commit/5a6c4fe424cf4b4727487966c85ca9c712fb2ebe))
* **model-sync:** add probe-backed channel filters ([#787](https://github.com/qixing-jk/all-api-hub/issues/787)) ([58ef832](https://github.com/qixing-jk/all-api-hub/commit/58ef8323cd3829c6a5b6c692a231ab375bbecf0a))
* **model-sync:** add reordering support for channel filters ([0ba83ed](https://github.com/qixing-jk/all-api-hub/commit/0ba83eddc40c6081ab6201da42843ce1f5901a9a))
* **options:** implement global settings search ([#788](https://github.com/qixing-jk/all-api-hub/issues/788)) ([4d61cd5](https://github.com/qixing-jk/all-api-hub/commit/4d61cd5dca77e1a33bda873b2aa3e2f81dbc9a5f))
* **options:** Implement scroll-aware search on mobile header ([#798](https://github.com/qixing-jk/all-api-hub/issues/798)) ([715dacf](https://github.com/qixing-jk/all-api-hub/commit/715dacfb113d65773b08338121dd1edcc36f9e85))
* **settings:** improve desktop tab overflow navigation ([#797](https://github.com/qixing-jk/all-api-hub/issues/797)) ([57cd158](https://github.com/qixing-jk/all-api-hub/commit/57cd15837469559875ef223e15c6c72db04e978b))
* **ui:** add bulk action threshold for CompactMultiSelect ([5e6d14c](https://github.com/qixing-jk/all-api-hub/commit/5e6d14cea5e272cd8ac0e3300d99765914d1a7d7))


### Bug Fixes

* **managed-site-channels:** update affected channel rows after model sync ([#789](https://github.com/qixing-jk/all-api-hub/issues/789)) ([414e0e0](https://github.com/qixing-jk/all-api-hub/commit/414e0e0a4a6b27bf7412160d12b5effbb671cc11))
* stabilize detectSiteType fallback for auth error messages ([#790](https://github.com/qixing-jk/all-api-hub/issues/790)) ([6a96eed](https://github.com/qixing-jk/all-api-hub/commit/6a96eed23fd56947b1c6c36ade784d9ee39a82a3))

## [3.36.0](https://github.com/qixing-jk/all-api-hub/compare/v3.35.0...v3.36.0) (2026-05-04)


### Features

* **account:** add one-click refresh for disabled accounts ([#784](https://github.com/qixing-jk/all-api-hub/issues/784)) ([0ab5bff](https://github.com/qixing-jk/all-api-hub/commit/0ab5bffa7e0f63a9591c27b4869797cca12e5607))
* add batch export from keys to managed-site channels ([#775](https://github.com/qixing-jk/all-api-hub/issues/775)) ([6917657](https://github.com/qixing-jk/all-api-hub/commit/69176573ff65417d49c439daae4826aca87dc525))
* **channel-migration:** Support AxonHub for channel migration ([#771](https://github.com/qixing-jk/all-api-hub/issues/771)) ([c780b3a](https://github.com/qixing-jk/all-api-hub/commit/c780b3ac1ccfc9d70d6620e7fe75d4dea222b1b2))
* **docs:** add link validation script and update workflow ([c109a96](https://github.com/qixing-jk/all-api-hub/commit/c109a961afbe309126ff44c3ecd9f317e91a5732))
* **key-management:** allow editing managed-site batch export models ([#780](https://github.com/qixing-jk/all-api-hub/issues/780)) ([d28a1ae](https://github.com/qixing-jk/all-api-hub/commit/d28a1ae61f94ca904c2371afde25c8c8d5904f53))
* **key-management:** support multi-account key filtering and grouped selection ([#778](https://github.com/qixing-jk/all-api-hub/issues/778)) ([18164ab](https://github.com/qixing-jk/all-api-hub/commit/18164abb4415e8a8aec1ff67e799631dcc0128d0))
* **managed-sites:** support claude code hub migration ([#774](https://github.com/qixing-jk/all-api-hub/issues/774)) ([09e0b2a](https://github.com/qixing-jk/all-api-hub/commit/09e0b2a03d1adfceb11b719fe218d44730c9d400))
* **options:** add feedback shortcuts to the options header ([1349a89](https://github.com/qixing-jk/all-api-hub/commit/1349a89a449032bf54671042ae44e12ac97dbe30))
* **react-devtools:** add enabled flag for conditional plugin control ([a413a4b](https://github.com/qixing-jk/all-api-hub/commit/a413a4b8b62fe433ac0d4ad7010ae0036022e452))


### Bug Fixes

* **docs:** sync translated docs on source moves ([0c947bc](https://github.com/qixing-jk/all-api-hub/commit/0c947bc4f8a2a3007c7ab2b01ecc1da9663933eb))
* **i18n:** localize remaining locale labels ([c7d3c5e](https://github.com/qixing-jk/all-api-hub/commit/c7d3c5e80330df6f64ad04f5453c2ef9a32202bb))
* **i18n:** localize telemetry mode labels ([9cb7682](https://github.com/qixing-jk/all-api-hub/commit/9cb76822cdeeceafc0ba42076a81eda9785101fa))
* increase max heights for dialog result and preview lists ([#777](https://github.com/qixing-jk/all-api-hub/issues/777)) ([9f397c9](https://github.com/qixing-jk/all-api-hub/commit/9f397c95c211632429a4c8da2de9f051bc178f23))
* **selection:** preserve checkbox indeterminate state ([#779](https://github.com/qixing-jk/all-api-hub/issues/779)) ([cf57ee5](https://github.com/qixing-jk/all-api-hub/commit/cf57ee511f817f6232adb3a9f31b7d0ee087f6d3))

## [3.35.0](https://github.com/qixing-jk/all-api-hub/compare/v3.34.0...v3.35.0) (2026-04-28)


### Features

* **managed-site:** add AxonHub managed-site support ([#762](https://github.com/qixing-jk/all-api-hub/issues/762)) ([bd1f124](https://github.com/qixing-jk/all-api-hub/commit/bd1f124dd05c96fd74dcdab171294eaca09efcd7))
* **managed-site:** add Claude Code Hub managed-site support ([#764](https://github.com/qixing-jk/all-api-hub/issues/764)) ([660fbdf](https://github.com/qixing-jk/all-api-hub/commit/660fbdf72502a49fcfc025ccd8181411e805d36e))


### Bug Fixes

* **account:** clarify current-login sorting and improve open-tab account matching ([#760](https://github.com/qixing-jk/all-api-hub/issues/760)) ([57d278b](https://github.com/qixing-jk/all-api-hub/commit/57d278b6349dbbdaae0da6f3c57976428192701f))
* refresh settings state and apply language after preferences import ([#758](https://github.com/qixing-jk/all-api-hub/issues/758)) ([46a25a9](https://github.com/qixing-jk/all-api-hub/commit/46a25a9b7c3ce7f46fc8d4afa34cf54a61279e2c))

## [3.34.0](https://github.com/qixing-jk/all-api-hub/compare/v3.33.0...v3.34.0) (2026-04-21)


### Features

* **account:** add created_at sorting and display support ([#727](https://github.com/qixing-jk/all-api-hub/issues/727)) ([d650555](https://github.com/qixing-jk/all-api-hub/commit/d650555fb313604fe874353ca110bff208e0ec6d))
* **account:** add opt-in current-site URL prefill for new accounts ([#713](https://github.com/qixing-jk/all-api-hub/issues/713)) ([ef5c77c](https://github.com/qixing-jk/all-api-hub/commit/ef5c77c250ebee6688e755e98e9131cce0313956))
* **accounts:** add bulk actions and failed-account controls in auto check-in ([#723](https://github.com/qixing-jk/all-api-hub/issues/723)) ([7e2abae](https://github.com/qixing-jk/all-api-hub/commit/7e2abae6a74dba8f1da1f3c71d148689bb3e0d18))
* **api-credential-profiles:** add telemetry config to profile dialog ([#754](https://github.com/qixing-jk/all-api-hub/issues/754)) ([76b36b1](https://github.com/qixing-jk/all-api-hub/commit/76b36b1ad2c9141501ead28b698d0caddac7436c))
* **api-credentials:** add usage telemetry and manual refresh ([#749](https://github.com/qixing-jk/all-api-hub/issues/749)) ([cac390d](https://github.com/qixing-jk/all-api-hub/commit/cac390d022d8ccab995814941dab459ed84a754f))
* **api-credentials:** improve profile card responsiveness ([9982edc](https://github.com/qixing-jk/all-api-hub/commit/9982edc62ae6bc09bd1e01fa1f666491c5c99686))
* **api:** add per-site API request limiting ([#739](https://github.com/qixing-jk/all-api-hub/issues/739)) ([3af9a4e](https://github.com/qixing-jk/all-api-hub/commit/3af9a4e77711ce67094dce6cf69ed3a7fe4adced))
* **KeyManagement:** auto-preselect account in add-token dialog ([95779c9](https://github.com/qixing-jk/all-api-hub/commit/95779c9e1f8c7455e53a1380462913eb7d15295a))
* **managed-site:** move header site switcher to right and allow unconfigured targets ([27883f9](https://github.com/qixing-jk/all-api-hub/commit/27883f93b75dc3e0196b0e017ef7652d61f76717))
* **model-list:** add account group filtering and group ratio display ([#735](https://github.com/qixing-jk/all-api-hub/issues/735)) ([3f5cb6a](https://github.com/qixing-jk/all-api-hub/commit/3f5cb6ab2c32b281d4a42805685a67e0546b86c6))
* **model-list:** add selectable batch model verification ([#741](https://github.com/qixing-jk/all-api-hub/issues/741)) ([7b1da47](https://github.com/qixing-jk/all-api-hub/commit/7b1da4749e0639d20c1d2566233467bc4817867a))
* **model-list:** enhance pricing discovery and filtering in model list ([#726](https://github.com/qixing-jk/all-api-hub/issues/726)) ([0325189](https://github.com/qixing-jk/all-api-hub/commit/0325189a0ffd1c0320f40c3f1e72a0bb12580c60))
* **model-list:** show account group ratio on hover ([#732](https://github.com/qixing-jk/all-api-hub/issues/732)) ([4ad0966](https://github.com/qixing-jk/all-api-hub/commit/4ad0966f123ff95ea0ebcd68854bbdbfa6f85f13))
* **model-list:** sort all-accounts selectors by loaded model count ([#734](https://github.com/qixing-jk/all-api-hub/issues/734)) ([5d30309](https://github.com/qixing-jk/all-api-hub/commit/5d303096e4ceaaca2316dbb38f332d192f17d371))
* **model-list:** support batch verification across all accounts ([#744](https://github.com/qixing-jk/all-api-hub/issues/744)) ([3e08f4f](https://github.com/qixing-jk/all-api-hub/commit/3e08f4f562f2a4d1a1fb13d487034b6cc90a0ceb))
* **model-list:** support multi-account filtering in all-accounts view ([#730](https://github.com/qixing-jk/all-api-hub/issues/730)) ([6fa15cb](https://github.com/qixing-jk/all-api-hub/commit/6fa15cb2c4e7f8e25fb8a90340e92f51c8e30cec))
* show managed-site channels and model sync pages when unconfigured ([#750](https://github.com/qixing-jk/all-api-hub/issues/750)) ([6ea974f](https://github.com/qixing-jk/all-api-hub/commit/6ea974f3a13404b80f65b54ed7100beac5158778))
* **ui:** add clear buttons to shared and business inputs ([#748](https://github.com/qixing-jk/all-api-hub/issues/748)) ([e579be8](https://github.com/qixing-jk/all-api-hub/commit/e579be82da404c21091b372019abfb97b28d1861))


### Bug Fixes

* **account:** add options page refresh action ([#716](https://github.com/qixing-jk/all-api-hub/issues/716)) ([da16ca6](https://github.com/qixing-jk/all-api-hub/commit/da16ca60b12dcf60147e3829a4f2f765ae2deff2))
* **AccountManagement:** correct reminder dialog visibility logic ([#729](https://github.com/qixing-jk/all-api-hub/issues/729)) ([4489d62](https://github.com/qixing-jk/all-api-hub/commit/4489d62192f830c3c1473cbf2fa0c3aca8951691))
* **AccountManagement:** resolve odd swap-like animation during reorder ([#752](https://github.com/qixing-jk/all-api-hub/issues/752)) ([8fad1e2](https://github.com/qixing-jk/all-api-hub/commit/8fad1e2298e027f998ed032b9a7503382feb5b09))
* **content:** avoid missed system theme changes in content root ([#728](https://github.com/qixing-jk/all-api-hub/issues/728)) ([6f6d44c](https://github.com/qixing-jk/all-api-hub/commit/6f6d44c74ada1090c9889c0c7c3d2d4eda209880))
* **device:** respect userAgentData.mobile for device classification ([3d51f4c](https://github.com/qixing-jk/all-api-hub/commit/3d51f4cc449c1f581706d46a04f55698fdd401ff))
* **docs:** stabilize translated anchor links ([c0eec43](https://github.com/qixing-jk/all-api-hub/commit/c0eec436cd883ed9f5518476395d60dbc7ba7bfd))
* **managed-site-channels:** stabilize row selection by channel id ([c995a29](https://github.com/qixing-jk/all-api-hub/commit/c995a29fa1d86eda028d7ef3cb7001f4db96432a))
* **model-list:** abort batch verification on stop ([#743](https://github.com/qixing-jk/all-api-hub/issues/743)) ([6c2879b](https://github.com/qixing-jk/all-api-hub/commit/6c2879be2347a1e0946512764e48653703bf43de))
* **model-list:** align all-model count with provider filter scope ([0ce1614](https://github.com/qixing-jk/all-api-hub/commit/0ce1614b178b3f6428b87bfd38dfeb7dac252afd))
* **model-list:** align model item header rows ([f4f42ce](https://github.com/qixing-jk/all-api-hub/commit/f4f42ce3813247b324eea220b8c5608a0b20cacf))
* **model-list:** improve small-screen model item layout ([48a8ef3](https://github.com/qixing-jk/all-api-hub/commit/48a8ef37a66dbe47962dc593b204548f0d6acd9d))
* **model-list:** improve virtual list layout ([#747](https://github.com/qixing-jk/all-api-hub/issues/747)) ([ae9ce49](https://github.com/qixing-jk/all-api-hub/commit/ae9ce490a3ac918f76882452f91ab7bf17ea46ff))
* **model-list:** replace zero-count fallback with loading/error states ([#731](https://github.com/qixing-jk/all-api-hub/issues/731)) ([b0b203b](https://github.com/qixing-jk/all-api-hub/commit/b0b203b6b95d8084da0f25bc100eb238b231996f))
* **model-sync:** keep row actions visible ([005706a](https://github.com/qixing-jk/all-api-hub/commit/005706a2c6f0ce4bed6bea7ab4ddba025103261b))
* **ModelList:** correct total model count calculation for all accounts ([2d0d1c7](https://github.com/qixing-jk/all-api-hub/commit/2d0d1c7b8edadf1d50e26b4fc240be2374c6be93))
* **ModelList:** preserve expanded state across model data refreshes ([#733](https://github.com/qixing-jk/all-api-hub/issues/733)) ([b1dcf20](https://github.com/qixing-jk/all-api-hub/commit/b1dcf203d105aa514ac7ca0fcf79890d49a654de))
* **options:** prevent options content from disappearing while refreshing ([#725](https://github.com/qixing-jk/all-api-hub/issues/725)) ([49fb323](https://github.com/qixing-jk/all-api-hub/commit/49fb32373e60e1c42d38022858a8ebc0d88c1313))
* **webdav:** accept partial content downloads ([#738](https://github.com/qixing-jk/all-api-hub/issues/738)) ([d1fe5b6](https://github.com/qixing-jk/all-api-hub/commit/d1fe5b6d2ce117c9f9c25f52ca9d47fd3c07b9eb))
* **wong:** implement GET-based token secret resolution ([#715](https://github.com/qixing-jk/all-api-hub/issues/715)) ([184cb73](https://github.com/qixing-jk/all-api-hub/commit/184cb73d50786fc5ad2ddcdc6956f6440b518a9d))


### Performance Improvements

* **account-management:** improve large account list rendering and loading ([#751](https://github.com/qixing-jk/all-api-hub/issues/751)) ([013eb18](https://github.com/qixing-jk/all-api-hub/commit/013eb18e8a4d09516ee250fb897ebc0d122ef146))

## [3.33.0](https://github.com/qixing-jk/all-api-hub/compare/v3.32.0...v3.33.0) (2026-04-11)


### Features

* **account:** add timeout for manual account data fetch ([6925e89](https://github.com/qixing-jk/all-api-hub/commit/6925e89941b2320817c28ed9d7157968d8100352))
* **accountDialog:** prompt managed-site setup before auto-config ([167b440](https://github.com/qixing-jk/all-api-hub/commit/167b4406ef3add0d99a489152ac4a12393e3a39b))
* **keyManagement:** enhance empty state with account selection guidance ([3abdad0](https://github.com/qixing-jk/all-api-hub/commit/3abdad059fe2e9f414d37fb12b75229b57aea920))
* **keyManagement:** show destructive empty state on key load failure ([24bc635](https://github.com/qixing-jk/all-api-hub/commit/24bc6357d3d087187ad591e57f97f98bd71a9381))
* **ManagedSiteVerification:** implement OTP input for verification codes ([160706a](https://github.com/qixing-jk/all-api-hub/commit/160706a80a8ddab88b17a3e514d62a647022a18a))
* **model-list:** add key management link to model key dialog ([10dcbd6](https://github.com/qixing-jk/all-api-hub/commit/10dcbd6e8bfea3eab75f3421ff52a45e229cd6be))
* **model-list:** implement empty states for source selection ([d7cf9fe](https://github.com/qixing-jk/all-api-hub/commit/d7cf9fefba5c02e2383d8b7900df22806fb6faa9))
* **model-list:** let source badges reuse account tag filtering ([d19ca17](https://github.com/qixing-jk/all-api-hub/commit/d19ca179c92efed850a61f7961df8b832ee77455))
* refine verification history status display ([09c0a3f](https://github.com/qixing-jk/all-api-hub/commit/09c0a3fd9033026d8955cd3b67631f624b43aba6))
* **translate:** implement incremental translation with git diff support ([bbbc93c](https://github.com/qixing-jk/all-api-hub/commit/bbbc93cf7adcd2f58ae4bcfab65ba0d746dab1b0))
* **ui:** clarify workflow-exit actions and preserve navigation history ([#697](https://github.com/qixing-jk/all-api-hub/issues/697)) ([173ae0e](https://github.com/qixing-jk/all-api-hub/commit/173ae0e5ab6401f09d1fadd4f7f7e2ba7c51dd75))
* Unify warning toasts and add follow-up actions for partial-success states ([#703](https://github.com/qixing-jk/all-api-hub/issues/703)) ([3a4719b](https://github.com/qixing-jk/all-api-hub/commit/3a4719bd8f155619f4ff2906f953bfa913e601dd))
* **updates:** add release-channel update reminders for manual installs ([#707](https://github.com/qixing-jk/all-api-hub/issues/707)) ([7bdd477](https://github.com/qixing-jk/all-api-hub/commit/7bdd4778867f30c8ee82d13c9b40bfe73de74cb6))


### Bug Fixes

* **account-dialog:** clarify managed-site setup flow and button behavior ([bd82606](https://github.com/qixing-jk/all-api-hub/commit/bd82606de1991ee84cd4e4c6d75474d750da99f2))
* **account-management:** verify current block status before showing temp window fallback reminder ([#701](https://github.com/qixing-jk/all-api-hub/issues/701)) ([1e9cf8f](https://github.com/qixing-jk/all-api-hub/commit/1e9cf8f9e24127f6648fae8207d8193ac9d14789))
* **content:** avoid stale redemption toast selection after filtering ([c087fe4](https://github.com/qixing-jk/all-api-hub/commit/c087fe44b67bf84a7896e1a16d564f0a864837b6))
* **docs:** refine translation guidelines and system prompt ([da4a737](https://github.com/qixing-jk/all-api-hub/commit/da4a737da31dce8771bf72060a0ac29e8e48ed68))
* Fix theme hydration race and stabilize menu tests ([72aa9b6](https://github.com/qixing-jk/all-api-hub/commit/72aa9b69b3bd9a886c5dfa912ddee0b03acb1202))
* **model-list:** restore account name badge for account-backed models ([45ea8f0](https://github.com/qixing-jk/all-api-hub/commit/45ea8f0dcbf8e84fafde49cf5b3ac8eab1603cf3))
* **settings:** prevent non-numeric managed-site admin user IDs ([115d8c1](https://github.com/qixing-jk/all-api-hub/commit/115d8c1f8aae275e5e921474604787af86bdefbb))
* **translate:** tighten changelog translation prompt guards ([14093ca](https://github.com/qixing-jk/all-api-hub/commit/14093ca2cd18935dedbf11a8432940a9aea459d8))
* **webdav:** best-effort upload deleted account changes before regular sync ([#705](https://github.com/qixing-jk/all-api-hub/issues/705)) ([ea451dc](https://github.com/qixing-jk/all-api-hub/commit/ea451dc1fe308e3ced6d338b600c70aecdd28e62))


### Performance Improvements

* **api:** stop fetching today request count on fast path ([9165e4d](https://github.com/qixing-jk/all-api-hub/commit/9165e4dc843b8472fb9c40aaba8cfb3b9b994c13))
* optimize today usage fetching with DoneHub query compatibility ([#700](https://github.com/qixing-jk/all-api-hub/issues/700)) ([0655288](https://github.com/qixing-jk/all-api-hub/commit/06552885aa47f96bb2fb81032551b01dbf34118d))

## [3.32.0](https://github.com/qixing-jk/all-api-hub/compare/v3.31.0...v3.32.0) (2026-04-06)


### Features

* **auto-checkin:** add actionable hint for unsupported site-type check-in results ([e5f196d](https://github.com/qixing-jk/all-api-hub/commit/e5f196dda53e19d46893114dc8d3ec7f5293f449))
* **auto-checkin:** add open-site action for all result rows ([#686](https://github.com/qixing-jk/all-api-hub/issues/686)) ([886a0c2](https://github.com/qixing-jk/all-api-hub/commit/886a0c24fc0aa90c9b6aee22d65fd41ca5549c68))
* **managed-verification:** add inline quick-config for New API ([#673](https://github.com/qixing-jk/all-api-hub/issues/673)) ([f6b077f](https://github.com/qixing-jk/all-api-hub/commit/f6b077f4846eb10984c55da0720f9f0b2543d93c))


### Bug Fixes

* **account-dialog:** keep dialog open during permission flow ([#672](https://github.com/qixing-jk/all-api-hub/issues/672)) ([3b20766](https://github.com/qixing-jk/all-api-hub/commit/3b20766a38c7d87cf7f994bd862f6e70a99da952))
* **background:** prevent shared temp contexts from being released prematurely ([#684](https://github.com/qixing-jk/all-api-hub/issues/684)) ([ee8bd05](https://github.com/qixing-jk/all-api-hub/commit/ee8bd05fd8c03bb7527d09cac8dc074186400b0e))
* **constants:** update Sub2API path configuration ([407d86e](https://github.com/qixing-jk/all-api-hub/commit/407d86e38daafa26d670e788d054176cdbc31aab))
* improve auto-detect hint when current tab needs reload after extension install/update ([#677](https://github.com/qixing-jk/all-api-hub/issues/677)) ([d2627c5](https://github.com/qixing-jk/all-api-hub/commit/d2627c5cf6f3fa41dd8794d0d864aa7984fff026))
* **managed-site-sync:** improve settings save robustness & filter validation ([1a7b179](https://github.com/qixing-jk/all-api-hub/commit/1a7b17902cf51d426026b3fc528a28ffc4916eb4))
* **preferences:** reorder sorting criteria to prioritize USER_SORT_FIELD ([#676](https://github.com/qixing-jk/all-api-hub/issues/676)) ([18dbba7](https://github.com/qixing-jk/all-api-hub/commit/18dbba7536631da85380b85f567b5b1ce3b545ca))
* treat nullish error messages as empty in getErrorMessage ([97e2305](https://github.com/qixing-jk/all-api-hub/commit/97e2305be757c92e4c26166c4b917a04f36569a5))
* **ui:** remove redundant cursor-pointer from interactive card variant ([a677b84](https://github.com/qixing-jk/all-api-hub/commit/a677b844f6541f846176ddc2dae49125bfa329d2))

## [3.31.0](https://github.com/qixing-jk/all-api-hub/compare/v3.30.0...v3.31.0) (2026-03-26)


### Features

* **account:** add advanced filtering for account list ([#668](https://github.com/qixing-jk/all-api-hub/issues/668)) ([1adaacf](https://github.com/qixing-jk/all-api-hub/commit/1adaacfca6bb670253920fcbdcc66ca77687f093))
* **AccountManagement:** improve responsive layout for filter components ([fd74c5e](https://github.com/qixing-jk/all-api-hub/commit/fd74c5e31193a3ac7a6f0a5f2571aca65ff311a6))
* **auto-checkin:** sort skipped accounts to table end ([ada8d9d](https://github.com/qixing-jk/all-api-hub/commit/ada8d9d30b42980ef4891f9d0320147bfef1800d)), closes [#667](https://github.com/qixing-jk/all-api-hub/issues/667)
* **cliProxy:** add connection check for management API ([#669](https://github.com/qixing-jk/all-api-hub/issues/669)) ([09671b5](https://github.com/qixing-jk/all-api-hub/commit/09671b5426c1071091d23936acd8cc7da052872e))
* **ManagedSiteChannels:** sort channels by id desc by default ([59ee7f9](https://github.com/qixing-jk/all-api-hub/commit/59ee7f9ef93a09ec9376bcd41f330a8a499c0e97))
* **model-list:** add fallback to account keys for model loading ([#661](https://github.com/qixing-jk/all-api-hub/issues/661)) ([eda4d48](https://github.com/qixing-jk/all-api-hub/commit/eda4d482770d6b07c195fae62d176aeb30959013))
* **safari:** add Safari release packaging and installation guide                                                                                                                         ([6089c0a](https://github.com/qixing-jk/all-api-hub/commit/6089c0a848de76250dfe96b7198c13c5820af153))
* **toast:** add generic fallback messages and improve toast handling ([1159021](https://github.com/qixing-jk/all-api-hub/commit/1159021c7c687f041eea04b3b3f245409ce7d9fa))


### Bug Fixes

* **account-dialog:** enhance cookie import with detailed error handling ([#670](https://github.com/qixing-jk/all-api-hub/issues/670)) ([2d538b2](https://github.com/qixing-jk/all-api-hub/commit/2d538b28168b13568112eb81513259234818551b))
* Align managed-site duplicate verification flow and warning status display ([#656](https://github.com/qixing-jk/all-api-hub/issues/656)) ([e43f6f7](https://github.com/qixing-jk/all-api-hub/commit/e43f6f76ec513d50e2829ec899f7c76d1dadfc7b))
* **channel-dialog:** add fallback success message for channel operations ([da6e212](https://github.com/qixing-jk/all-api-hub/commit/da6e212a9477062ab32fa73296f7da5a76c090c3))
* fall back from temp windows to tabs when browser windows are blocked ([#657](https://github.com/qixing-jk/all-api-hub/issues/657)) ([26b5ea5](https://github.com/qixing-jk/all-api-hub/commit/26b5ea518734b799d29a6bc9882b8a46768c9b2e))
* **i18n:** restore mistakenly removed CLI proxy provider i18n keys ([#651](https://github.com/qixing-jk/all-api-hub/issues/651)) ([640ebcb](https://github.com/qixing-jk/all-api-hub/commit/640ebcbaf6a21009d48b997d09bbac17f40ac96d))
* internationalize UI strings and error messages ([#652](https://github.com/qixing-jk/all-api-hub/issues/652)) ([4eeea94](https://github.com/qixing-jk/all-api-hub/commit/4eeea94c75e25c5c986790d135aeb07a4d004856))
* **managed-site:** don't block channel import when key model loading fails ([#662](https://github.com/qixing-jk/all-api-hub/issues/662)) ([98ccfe6](https://github.com/qixing-jk/all-api-hub/commit/98ccfe616bc95b715fee024c07fcc6d5cb8a929d))
* **managedSites:** replace token.models with live model discovery ([#664](https://github.com/qixing-jk/all-api-hub/issues/664)) ([ab80a79](https://github.com/qixing-jk/all-api-hub/commit/ab80a798a2859c1c091fc0690728bf6c582d18f5))
* modal-contained floating layers for dialogs and add regression coverage ([#663](https://github.com/qixing-jk/all-api-hub/issues/663)) ([0b6f6e0](https://github.com/qixing-jk/all-api-hub/commit/0b6f6e0c53468648db158ef33f5ff2a715774704))
* **options:** prevent sticky table actions from overlapping the sidebar overlay ([23d8cc2](https://github.com/qixing-jk/all-api-hub/commit/23d8cc21edba8d72400e0ffc4f4a9e4cab0d8c80))
* remove React act warnings in tests and clean up CopyKeyDialog timeout ([#650](https://github.com/qixing-jk/all-api-hub/issues/650)) ([7aafb56](https://github.com/qixing-jk/all-api-hub/commit/7aafb5638362cabbacf31ad575e3ab6b2aa4516a))
* **sub2api:** require explicit group selection for key creation ([#666](https://github.com/qixing-jk/all-api-hub/issues/666)) ([5b09dca](https://github.com/qixing-jk/all-api-hub/commit/5b09dca8a338aa1126fcf6cef1d98391ae00c561))
* **ui:** stabilize layering for sticky tables and shared overlays ([#658](https://github.com/qixing-jk/all-api-hub/issues/658)) ([0c82fa8](https://github.com/qixing-jk/all-api-hub/commit/0c82fa85c4fb04bb2d8f78f47392d8ff04ac0bf6))
* **UpdateLogDialog:** make footer layout responsive to prevent overflow ([82c6deb](https://github.com/qixing-jk/all-api-hub/commit/82c6deb67f8700f0b5c989223e90c70f5fd9a847))
* **webdav:** prepare backup directory before write-like reads ([#646](https://github.com/qixing-jk/all-api-hub/issues/646)) ([bb8f5ae](https://github.com/qixing-jk/all-api-hub/commit/bb8f5ae2bfb1a375e137a12ce0afc49d5b6daeb6))
* **workflows:** include hidden files in artifact uploads ([c6249c4](https://github.com/qixing-jk/all-api-hub/commit/c6249c444d7648663a17eb31c04e216895e0bffe))

## [3.30.0](https://github.com/qixing-jk/all-api-hub/compare/v3.29.0...v3.30.0) (2026-03-23)


### Features

* Add managed-site channel migration mode and preview ([#642](https://github.com/qixing-jk/all-api-hub/issues/642)) ([607d0b3](https://github.com/qixing-jk/all-api-hub/commit/607d0b39ced0cb9934d01ed315826fe8ffd4b854))
* Add OpenCode/OpenClaw support to CC Switch export ([#635](https://github.com/qixing-jk/all-api-hub/issues/635)) ([6c8e079](https://github.com/qixing-jk/all-api-hub/commit/6c8e0792ff0ed932b210fc96023855bce87e1eb9))
* **i18n:** add Japanese language support ([#640](https://github.com/qixing-jk/all-api-hub/issues/640)) ([e227cbc](https://github.com/qixing-jk/all-api-hub/commit/e227cbc49769ed18b044d5575a265e411b37c57f))
* **i18n:** add Traditional Chinese (zh-TW) localization ([#636](https://github.com/qixing-jk/all-api-hub/issues/636)) ([9b1a6ba](https://github.com/qixing-jk/all-api-hub/commit/9b1a6ba083897d8680793b0a6589b87f799ef582))
* **i18n:** remove beta disclaimers and add beta badges for migration ([6cadb21](https://github.com/qixing-jk/all-api-hub/commit/6cadb21e5162edc7bbf1ada42eed2ef980a67c69))
* **managed-site:** add site type switcher and reset state on change ([2bcc655](https://github.com/qixing-jk/all-api-hub/commit/2bcc6553a336519a438741903e0cb1a08ef15808))
* **managed-sites:** support real key loading for Done Hub & Veloera ([d3bb0a0](https://github.com/qixing-jk/all-api-hub/commit/d3bb0a0dd60e52a9a0e74a96a680c9ede8b412ae))
* replace options header action with theme and language controls and add onboarding language select ([#629](https://github.com/qixing-jk/all-api-hub/issues/629)) ([6d28835](https://github.com/qixing-jk/all-api-hub/commit/6d28835e81b0154a894da13a816376c8f01ad33b))
* **ui:** implement consistent document title formatting ([8d2fadd](https://github.com/qixing-jk/all-api-hub/commit/8d2faddce14bf3cdbd75ef9ff9cfda571821a811))
* **verification:** persist probe results for durable targets ([#643](https://github.com/qixing-jk/all-api-hub/issues/643)) ([ecc476d](https://github.com/qixing-jk/all-api-hub/commit/ecc476d5452565d9862d3574940fb40f55c6daf0))


### Bug Fixes

* **react-devtools:** improve auto-start reliability and backend validation ([4ccf1c6](https://github.com/qixing-jk/all-api-hub/commit/4ccf1c6cf37f1cedc660660913f785939be67100))
* **url:** retry anchor scrolling for lazy-loaded content ([66caef8](https://github.com/qixing-jk/all-api-hub/commit/66caef82766cf8db3af8cd6bade229ee7119dcc6))
* **webdav:** handle Nutstore 409 AncestorsNotFound as missing backup ([#637](https://github.com/qixing-jk/all-api-hub/issues/637)) ([d3da9fa](https://github.com/qixing-jk/all-api-hub/commit/d3da9fad699babcd187bee9aed6201f3318081ee))


### Performance Improvements

* Add diagnostics tooling and lazy-load settings tabs ([#638](https://github.com/qixing-jk/all-api-hub/issues/638)) ([5f81c75](https://github.com/qixing-jk/all-api-hub/commit/5f81c75e9d10fd6ae72c797f209a26f54286f2a2))
* Add lazy-loaded popup and options views and comparison reports ([#634](https://github.com/qixing-jk/all-api-hub/issues/634)) ([9304b91](https://github.com/qixing-jk/all-api-hub/commit/9304b9129c1ec2a46e1992edc33c17de10cdc110))
* Make content script features configurable via prefs ([#641](https://github.com/qixing-jk/all-api-hub/issues/641)) ([64a2c38](https://github.com/qixing-jk/all-api-hub/commit/64a2c387e89b5d103e73567c7b94bdc672648558))

## [3.29.0](https://github.com/qixing-jk/all-api-hub/compare/v3.28.0...v3.29.0) (2026-03-19)


### Features

* add community feedback channel across UI and docs ([feb32b5](https://github.com/qixing-jk/all-api-hub/commit/feb32b50a889edee282d304196e476a8730913c9))
* **auto-checkin:** add bulk manual sign-in for failed accounts ([#624](https://github.com/qixing-jk/all-api-hub/issues/624)) ([5ccfa10](https://github.com/qixing-jk/all-api-hub/commit/5ccfa104915f795ad1744f23f3e9ae2442a11416))
* **i18n:** add Traditional Chinese locale and update default locale ([795c9c7](https://github.com/qixing-jk/all-api-hub/commit/795c9c73b523a5471397f4dd8d7d3d49306505dc))
* **i18n:** enhance language detection and docs locale handling ([8b575b3](https://github.com/qixing-jk/all-api-hub/commit/8b575b329a5138e72438633844388c83b81f6729))
* **i18n:** migrate to function-based translations ([425663a](https://github.com/qixing-jk/all-api-hub/commit/425663ad2a7d2ca4f0d0e47ca2ed7b19de8a0b28))


### Bug Fixes

* **browser:** add onSuspend lifecycle handler for temp context cleanup ([#625](https://github.com/qixing-jk/all-api-hub/issues/625)) ([ae69fee](https://github.com/qixing-jk/all-api-hub/commit/ae69feea5f75da59409534c232eac6b8c755423b))
* correct i18n keys and add missing translations ([de89bf5](https://github.com/qixing-jk/all-api-hub/commit/de89bf55898c85d89e6f773f6bde3beee4560053))
* **KeyManagement:** enhance token visibility with loading state ([8a379e9](https://github.com/qixing-jk/all-api-hub/commit/8a379e9d11b9c88af720b7522cdf34965faf7f4b))
* **toolbar:** preserve user gesture to open side panel in Chromium ([2d455e3](https://github.com/qixing-jk/all-api-hub/commit/2d455e38e6b625744c04bce9e2d35ed273d4e87e))

## [3.28.0](https://github.com/qixing-jk/all-api-hub/compare/v3.27.0...v3.28.0) (2026-03-16)


### Features

* **api-credential-profiles:** add API type override indicator ([c8856fc](https://github.com/qixing-jk/all-api-hub/commit/c8856fcd2e855f834d527b01e59cfe5c6d04bcbb))
* **api-credential-profiles:** add CLI support verification ([#602](https://github.com/qixing-jk/all-api-hub/issues/602)) ([5cc15ad](https://github.com/qixing-jk/all-api-hub/commit/5cc15ad77dac619f685a03672086cb4e0ec17e66))
* **api-credential-profiles:** add profile deep link to Model Management ([#603](https://github.com/qixing-jk/all-api-hub/issues/603)) ([cfabb66](https://github.com/qixing-jk/all-api-hub/commit/cfabb666568d2aade18b5d0e7643d5133ca12c71))
* **key-management:** add managed-site channel status to Key Management ([#593](https://github.com/qixing-jk/all-api-hub/issues/593)) ([0f3b05f](https://github.com/qixing-jk/all-api-hub/commit/0f3b05f01734184c37e3a87670074e64777d0d3c))
* **key-management:** add Veloera managed-site status support guard ([#599](https://github.com/qixing-jk/all-api-hub/issues/599)) ([c946831](https://github.com/qixing-jk/all-api-hub/commit/c9468317718ebafaea34a12468e91b278e1eedec))
* **key-management:** improve API credential profile naming ([3df7c7e](https://github.com/qixing-jk/all-api-hub/commit/3df7c7ed52252704ec324d1cfa506fef3d7ecc8c))
* **managed-site:** add New API login-assist fields and session verification ([#606](https://github.com/qixing-jk/all-api-hub/issues/606)) ([a4c8162](https://github.com/qixing-jk/all-api-hub/commit/a4c816267ce779bd646d32c816f73f06c17433ae))
* **managed-site:** ranked channel matching with shared inspection flow ([#597](https://github.com/qixing-jk/all-api-hub/issues/597)) ([145c7fe](https://github.com/qixing-jk/all-api-hub/commit/145c7fe85836af52c6b87778a2cd27efb297eee3))
* **managed-sites:** support masked token keys in channel status ([#604](https://github.com/qixing-jk/all-api-hub/issues/604)) ([0bf75b1](https://github.com/qixing-jk/all-api-hub/commit/0bf75b1f6fad55558e64704fc937f2025d9f495b))
* **model-list:** add API credential profile support in model list ([#600](https://github.com/qixing-jk/all-api-hub/issues/600)) ([03999a3](https://github.com/qixing-jk/all-api-hub/commit/03999a322ea5766860af7eb0bd991fa230dfc777))
* **onboarding:** add language selector with persistence  ([#596](https://github.com/qixing-jk/all-api-hub/issues/596)) ([e811fd5](https://github.com/qixing-jk/all-api-hub/commit/e811fd5b62cc7c98fe607ba98b2303367946f3a5))


### Bug Fixes

* **BasicSettings:** improve permission dialog button layout ([775569f](https://github.com/qixing-jk/all-api-hub/commit/775569f4578ee8f3f8164d34b2113eeae656b44b))
* **i18n:** respect detected browser language during startup ([#595](https://github.com/qixing-jk/all-api-hub/issues/595)) ([858319a](https://github.com/qixing-jk/all-api-hub/commit/858319a922e02ce4b06d041505530e24e666cc5d))

## [3.27.0](https://github.com/qixing-jk/all-api-hub/compare/v3.26.0...v3.27.0) (2026-03-12)


### Features

* **account:** add disabled/enabled account status filtering ([4ce7a9b](https://github.com/qixing-jk/all-api-hub/commit/4ce7a9b0a818fc0a98ee822bedccdac622f731f3)), closes [#541](https://github.com/qixing-jk/all-api-hub/issues/541)
* **account:** disambiguate duplicate account names globally ([#591](https://github.com/qixing-jk/all-api-hub/issues/591)) ([4dacbee](https://github.com/qixing-jk/all-api-hub/commit/4dacbee8595ab37b02e49537502e8f89f2cb3bd1))
* **ui:** add feedback & support section with GitHub integration ([#585](https://github.com/qixing-jk/all-api-hub/issues/585)) ([913d9d7](https://github.com/qixing-jk/all-api-hub/commit/913d9d71aa8f2b7676f8f1a0f90e10fb6399c4ba))


### Bug Fixes

* refine side panel support detection with mobile fallback ([#586](https://github.com/qixing-jk/all-api-hub/issues/586)) ([9a20758](https://github.com/qixing-jk/all-api-hub/commit/9a2075899b7b23a97411d636d27c5efbda3a481a))

## [3.26.0](https://github.com/qixing-jk/all-api-hub/compare/v3.25.0...v3.26.0) (2026-03-07)


### Features

* **account-menu:** add locate channel action with filtered navigation ([#567](https://github.com/qixing-jk/all-api-hub/issues/567)) ([c3fd9f2](https://github.com/qixing-jk/all-api-hub/commit/c3fd9f20a09ff87f7438f8313e4b6d33f27c0893))
* **account:** add configurable duplicate account warning ([#568](https://github.com/qixing-jk/all-api-hub/issues/568)) ([0582cdc](https://github.com/qixing-jk/all-api-hub/commit/0582cdcd4c3023aad80e3f411d763462102ab898))
* **account:** add delete option for disabled accounts in action menu ([dc5c13c](https://github.com/qixing-jk/all-api-hub/commit/dc5c13c1608faed8faff649dcf405e44fdd75d98))
* **accounts:** add one-click duplicate cleanup by origin + user id ([#570](https://github.com/qixing-jk/all-api-hub/issues/570)) ([ba31bd6](https://github.com/qixing-jk/all-api-hub/commit/ba31bd62f2d4cb17acaf42c527af44b2d518f323))
* add support for token notes in credential profiles export ([aa32ac1](https://github.com/qixing-jk/all-api-hub/commit/aa32ac1381ac77068573d86319ef7a4b59d87f48))
* **import:** add CLIProxy provider type selection and endpoint normalization ([#576](https://github.com/qixing-jk/all-api-hub/issues/576)) ([bd4c29f](https://github.com/qixing-jk/all-api-hub/commit/bd4c29ffccf357c3ad3e1258161c69a61966b9c3))
* **navigation:** add API credential profiles page navigation support ([#557](https://github.com/qixing-jk/all-api-hub/issues/557)) ([08b8af2](https://github.com/qixing-jk/all-api-hub/commit/08b8af298d96564166943ff873b44a4dbb59ea0a))
* **popup:** add API Credentials view to popup view switch ([#569](https://github.com/qixing-jk/all-api-hub/issues/569)) ([da71d52](https://github.com/qixing-jk/all-api-hub/commit/da71d52163127a85e2c5aedfc9f25f41b75d13f8))
* **redemption:** add post-redeem account balance refresh ([#564](https://github.com/qixing-jk/all-api-hub/issues/564)) ([10e2c78](https://github.com/qixing-jk/all-api-hub/commit/10e2c784e963143d8b1a6072150e55bd33d2977c))
* **sub2api:** add key management support for sub2api accounts ([#572](https://github.com/qixing-jk/all-api-hub/issues/572)) ([5214190](https://github.com/qixing-jk/all-api-hub/commit/5214190f2ef5ccf6a39a536d67a2b40d4fbff119))
* **webdav:** add selective sync data selection ([#571](https://github.com/qixing-jk/all-api-hub/issues/571)) ([689a99f](https://github.com/qixing-jk/all-api-hub/commit/689a99f3efcea6739812cf42bef957310a1a5951))


### Bug Fixes

* **account:** preserve custom check-in data during account re-detection ([28b3f66](https://github.com/qixing-jk/all-api-hub/commit/28b3f664013662be6143533b237a0147ed01b830))
* **auto-checkin:** add deterministic catch-up for missed fixed-time runs ([#574](https://github.com/qixing-jk/all-api-hub/issues/574)) ([bf6203c](https://github.com/qixing-jk/all-api-hub/commit/bf6203c1ca8faeb5638275b071764d01064aed21))
* **auto-checkin:** remove custom check-in URL fallback in resolveCheckInUrl ([e3bce39](https://github.com/qixing-jk/all-api-hub/commit/e3bce3910c8ac198c0a98d56b581a9655f0a0f78))
* prefer managed site's default group over source token groups ([#573](https://github.com/qixing-jk/all-api-hub/issues/573)) ([b90c212](https://github.com/qixing-jk/all-api-hub/commit/b90c212a8a678e2f23e26c70359a424f7d94e976))
* **prefs:** keep WebDAV sync selection and refresh settings device-local ([#575](https://github.com/qixing-jk/all-api-hub/issues/575)) ([4486a1e](https://github.com/qixing-jk/all-api-hub/commit/4486a1e6b2ae0a1217c92d87d78a68833b49c276))

## [3.25.0](https://github.com/qixing-jk/all-api-hub/compare/v3.24.0...v3.25.0) (2026-03-02)


### Features

* **auto-checkin:** add Cloudflare Turnstile support for auto check-in ([#525](https://github.com/qixing-jk/all-api-hub/issues/525)) ([f2b5e9a](https://github.com/qixing-jk/all-api-hub/commit/f2b5e9a2a45bcf65d248592671e41541c944c2e3))
* **ccswitch:** add /v1 endpoint auto-appending for Codex app ([#523](https://github.com/qixing-jk/all-api-hub/issues/523)) ([e743574](https://github.com/qixing-jk/all-api-hub/commit/e743574c77d193358afb267fd4a57c3c236e52c4))
* **model-redirect:** add opt-in prune for invalid mapping targets ([#524](https://github.com/qixing-jk/all-api-hub/issues/524)) ([0a6570f](https://github.com/qixing-jk/all-api-hub/commit/0a6570f77f3edc21c8d546f68a3c8e1000549858))
* **temp-window:** add 401/429 response sniffing to reduce false positives ([#522](https://github.com/qixing-jk/all-api-hub/issues/522)) ([535e11e](https://github.com/qixing-jk/all-api-hub/commit/535e11e2cf8c74e0a9dc2b847262fb2de1321744))


### Bug Fixes

* ensure changelog dialog respects default preferences ([93fb345](https://github.com/qixing-jk/all-api-hub/commit/93fb34574c12e08da39531a05bc44d91bdbc62f5))
* **locales:** correct misleading cookie auth warnings and descriptions ([0890bde](https://github.com/qixing-jk/all-api-hub/commit/0890bdec4c0d31aa687f60e3395fbf10e183b50d))
* **sidebar:** prevent content overflow in small window view ([4586e8a](https://github.com/qixing-jk/all-api-hub/commit/4586e8a4dca76f90ecec4b593ef3948f67cc0e5b))

## [3.24.0](https://github.com/qixing-jk/all-api-hub/compare/v3.23.0...v3.24.0) (2026-02-26)


### Features

* **changelog:** implement inline update-log UI for extension updates ([#514](https://github.com/qixing-jk/all-api-hub/issues/514)) ([ec2283e](https://github.com/qixing-jk/all-api-hub/commit/ec2283e2d2d6a5dc8597c0ab392753105583b0df))
* **changelog:** show changelog on first UI open after update ([#512](https://github.com/qixing-jk/all-api-hub/issues/512)) ([72f3da3](https://github.com/qixing-jk/all-api-hub/commit/72f3da330778fcd40823fda23e95bc0e25e939a9))
* **dev:** enhance dev experience with dynamic manifest description ([7ffbc6d](https://github.com/qixing-jk/all-api-hub/commit/7ffbc6dfd99c5ae83819ef8ed5d497c3e8585ef1))
* **docs-link:** add language-aware documentation URL generation ([#517](https://github.com/qixing-jk/all-api-hub/issues/517)) ([9304adb](https://github.com/qixing-jk/all-api-hub/commit/9304adbd34f9214d7389dc910bf1df9493f04f86))
* **i18n:** update manifest description for all locales ([440d6fc](https://github.com/qixing-jk/all-api-hub/commit/440d6fc2ae2f2fa998ebb28f8a3f9ebb413e8875))
* **ldoh:** add LDOH site lookup integration ([#515](https://github.com/qixing-jk/all-api-hub/issues/515)) ([d32f2bb](https://github.com/qixing-jk/all-api-hub/commit/d32f2bb387be22473780d5b83ac86c559a73fa74))
* **ldoh:** restrict temp-window fallback to 403-only for LDOH site list ([#518](https://github.com/qixing-jk/all-api-hub/issues/518)) ([8326aa6](https://github.com/qixing-jk/all-api-hub/commit/8326aa63d5cf0bbc62597a2170b9ec66a8ea83a5))
* **preferences:** re-enable changelog-on-update during v13-&gt;v14 migration ([406e321](https://github.com/qixing-jk/all-api-hub/commit/406e321935f6753c0218f5528427482d9fa735af))
* **UpdateLogDialog:** increase iframe height and add max height constraint ([32aa929](https://github.com/qixing-jk/all-api-hub/commit/32aa929e7d0ecfcced243f5ceb650a7590f2b0b2))

## [3.23.0](https://github.com/qixing-jk/all-api-hub/compare/v3.22.0...v3.23.0) (2026-02-24)


### Features

* **auto-checkin:** add support for single-account quick check-in ([#502](https://github.com/qixing-jk/all-api-hub/issues/502)) ([81dc734](https://github.com/qixing-jk/all-api-hub/commit/81dc734f364841faad95015e48fe57ebbcffaa7f))
* **channels:** make channel URLs clickable and improve search behavior ([e7d2725](https://github.com/qixing-jk/all-api-hub/commit/e7d2725708a96117ce98253d3045c570eab2134a))
* **key-management:** implement all-accounts view with per-account loading ([#500](https://github.com/qixing-jk/all-api-hub/issues/500)) ([774dfec](https://github.com/qixing-jk/all-api-hub/commit/774dfeccef343ae7dad9aca3862fde662d032f18))
* **model-redirect:** add bulk clear functionality for channel mappings ([#503](https://github.com/qixing-jk/all-api-hub/issues/503)) ([af028b8](https://github.com/qixing-jk/all-api-hub/commit/af028b86cca688dea56277e063ed3b932380029e))


### Bug Fixes

* **locales:** correct priority hint text in channel dialog ([8b939aa](https://github.com/qixing-jk/all-api-hub/commit/8b939aa657c0e0af8097b612b4aed75c4596afc5))
* **model-redirect:** add version-safety guardrails to mapping generation ([#506](https://github.com/qixing-jk/all-api-hub/issues/506)) ([d84e415](https://github.com/qixing-jk/all-api-hub/commit/d84e4155953f8718694c2497c7f499cb88ff6397))
* **sidepanel:** add fallback support for unsupported side panel environments ([#505](https://github.com/qixing-jk/all-api-hub/issues/505)) ([e6b8774](https://github.com/qixing-jk/all-api-hub/commit/e6b87741387d860d32758d9465d9213d2ce6f3ab))

## [3.22.0](https://github.com/qixing-jk/all-api-hub/compare/v3.21.0...v3.22.0) (2026-02-21)


### Features

* **account:** exclude disabled accounts from refresh and UI operations ([#494](https://github.com/qixing-jk/all-api-hub/issues/494)) ([d6a31e8](https://github.com/qixing-jk/all-api-hub/commit/d6a31e84dcecbd8805b719dec846fdccf1802411))
* **docs:** add sitemap plugin for SEO support ([634950d](https://github.com/qixing-jk/all-api-hub/commit/634950d861e98b9419abd5612b0fba888b3effc7))
* **e2e:** add Playwright smoke tests for extension pages ([#496](https://github.com/qixing-jk/all-api-hub/issues/496)) ([afbcc37](https://github.com/qixing-jk/all-api-hub/commit/afbcc379cbb586c54d22e8525ad78a964888687e))
* **model-list:** add key compatibility check and creation flow ([#495](https://github.com/qixing-jk/all-api-hub/issues/495)) ([beb19da](https://github.com/qixing-jk/all-api-hub/commit/beb19da39b4c411d645721dc99ced13785411772))
* **share:** add account and overview snapshot sharing ([#497](https://github.com/qixing-jk/all-api-hub/issues/497)) ([2ef9db7](https://github.com/qixing-jk/all-api-hub/commit/2ef9db794b3ae57571e207179fb8f889587bbc49))


### Bug Fixes

* **spinner:** Can't see spinner and show left icon and spinner at the same time ([#498](https://github.com/qixing-jk/all-api-hub/issues/498)) ([d33be0a](https://github.com/qixing-jk/all-api-hub/commit/d33be0a1e2d49d54b4e1985acc2b58548a4a053c))


### Reverts

* remove Cloudflare Turnstile auto-checkin fallback feature docs ([4b777ad](https://github.com/qixing-jk/all-api-hub/commit/4b777ad9dfc553df42cd9eb01f5385f491426bfb))

## [3.21.0](https://github.com/qixing-jk/all-api-hub/compare/v3.20.0...v3.21.0) (2026-02-17)


### Features

* **api-credential-profiles:** add standalone API credential profiles ([#487](https://github.com/qixing-jk/all-api-hub/issues/487)) ([2d2969e](https://github.com/qixing-jk/all-api-hub/commit/2d2969ed2e6d546eb517fc6aa2eeb95be7e7a13c))
* **balance-history:** add multi-account charts, overview, and unified table ([#491](https://github.com/qixing-jk/all-api-hub/issues/491)) ([3166f55](https://github.com/qixing-jk/all-api-hub/commit/3166f5554a4f64aa9ee3d398806033b84500802f))
* **context-menus:** per-entry visibility toggles + live refresh ([#485](https://github.com/qixing-jk/all-api-hub/issues/485)) ([ee6d3f7](https://github.com/qixing-jk/all-api-hub/commit/ee6d3f76a57d383ead7c4e1ed460cde6a45bd107))
* **done-hub:** add Done Hub management support ([#490](https://github.com/qixing-jk/all-api-hub/issues/490)) ([4aaaea3](https://github.com/qixing-jk/all-api-hub/commit/4aaaea3bb12d440e149117a45c177ad1b4a49d2c))
* **key-empty-state:** introduce key creation options in the key empty state ([#488](https://github.com/qixing-jk/all-api-hub/issues/488)) ([995ebf2](https://github.com/qixing-jk/all-api-hub/commit/995ebf2dacfbea84dca4037277de1c972a69be69))

## [3.20.0](https://github.com/qixing-jk/all-api-hub/compare/v3.19.0...v3.20.0) (2026-02-15)


### Features

* **key-management:** display group identifier in selection labels ([#482](https://github.com/qixing-jk/all-api-hub/issues/482)) ([b1bf115](https://github.com/qixing-jk/all-api-hub/commit/b1bf115c9042912e4aaef11e1eeff9876eb70718))


### Bug Fixes

* **user-preferences:** change autoProvisionKeyOnAccountAdd default to false ([#484](https://github.com/qixing-jk/all-api-hub/issues/484)) ([6d32600](https://github.com/qixing-jk/all-api-hub/commit/6d32600cee1a3ab88afa944670164cb9385cf0bb))

## [3.19.0](https://github.com/qixing-jk/all-api-hub/compare/v3.18.0...v3.19.0) (2026-02-13)


### Features

* **account:** enhance site/account detection for multi-account support ([#458](https://github.com/qixing-jk/all-api-hub/issues/458)) ([e60e37d](https://github.com/qixing-jk/all-api-hub/commit/e60e37d3449949564e28baf6054f4282157140da))
* add Octopus managed site integration ([#442](https://github.com/qixing-jk/all-api-hub/issues/442)) ([c1f9123](https://github.com/qixing-jk/all-api-hub/commit/c1f912382fffdbda37d188e071702f4711feb41c))
* **api-verification:** support models probe for all API types ([#471](https://github.com/qixing-jk/all-api-hub/issues/471)) ([777dc9d](https://github.com/qixing-jk/all-api-hub/commit/777dc9df1ab95f8931f7be87d54552d38838f37c))
* **apiService:** add rate limiting for log endpoints ([#472](https://github.com/qixing-jk/all-api-hub/issues/472)) ([fb8b987](https://github.com/qixing-jk/all-api-hub/commit/fb8b9874d2fdcbdf3694ac233aceda97d1dd315e))
* auto-provision and manual add API keys for accounts ([#468](https://github.com/qixing-jk/all-api-hub/issues/468)) ([b5870dd](https://github.com/qixing-jk/all-api-hub/commit/b5870dd410d31508f0a330993322bc279f949643))
* **managedSite:** add key parameter to prevent duplicate channels ([b11d8da](https://github.com/qixing-jk/all-api-hub/commit/b11d8da401f362e80e0aa53c3c378e057b945514))


### Bug Fixes

* **account:** filter out disabled accounts in UI components ([#464](https://github.com/qixing-jk/all-api-hub/issues/464)) ([9bc227a](https://github.com/qixing-jk/all-api-hub/commit/9bc227a20bf9ea9d9e04c5aa929fffbdd4ccf93e))
* **i18n:** avoid affecting website language value ([#469](https://github.com/qixing-jk/all-api-hub/issues/469)) ([48bef57](https://github.com/qixing-jk/all-api-hub/commit/48bef57b6a6742f74d768ca344ffed16a7c8c985))
* **i18n:** update auto check-in completion message ([bcbf0e3](https://github.com/qixing-jk/all-api-hub/commit/bcbf0e3a2bda0cef5987970adc492d35a4bca384))

## [3.18.0](https://github.com/qixing-jk/all-api-hub/compare/v3.17.0...v3.18.0) (2026-02-09)


### Features

* **balanceHistory:** add currency conversion for USD/CNY ([#454](https://github.com/qixing-jk/all-api-hub/issues/454)) ([e105cdf](https://github.com/qixing-jk/all-api-hub/commit/e105cdf9de0d6d5d9498bbc363d4b8a099348804))
* **TagFilter:** add overflow display mode control ([#450](https://github.com/qixing-jk/all-api-hub/issues/450)) ([1cb3ea5](https://github.com/qixing-jk/all-api-hub/commit/1cb3ea58d1885e0bef787f796d9fc19cb1ef0f0b))
* **ui:** add horizontal scroll controls for tabs ([#452](https://github.com/qixing-jk/all-api-hub/issues/452)) ([48b33ec](https://github.com/qixing-jk/all-api-hub/commit/48b33ec2d4fa4be627aaf5fac5b9a2b5ebdf7742))
* **ui:** adjust default size classes for ToggleButton ([a8ec164](https://github.com/qixing-jk/all-api-hub/commit/a8ec164bbecd727e12c787ac0a71eed22955cdd6))


### Bug Fixes

* **detectSiteType:** fetch original HTML title instead of JS-modified one ([d51bd00](https://github.com/qixing-jk/all-api-hub/commit/d51bd00f3ce5ecf449089ebd4410de8f39de02d0))

## [3.17.0](https://github.com/qixing-jk/all-api-hub/compare/v3.16.0...v3.17.0) (2026-02-08)


### Features

* Implement daily balance history feature with UI improvements ([#446](https://github.com/qixing-jk/all-api-hub/issues/446)) ([3a584ad](https://github.com/qixing-jk/all-api-hub/commit/3a584adea9faf30c2d25798150247a5b1345231a))
* **ui:** improve responsive layout for ManagedSiteChannels toolbar ([75537c3](https://github.com/qixing-jk/all-api-hub/commit/75537c3621b93696b8d5fb4dbfbd4c48262a31d0))


### Bug Fixes

* **ExportSection:** resolve responsive display issues ([f849dff](https://github.com/qixing-jk/all-api-hub/commit/f849dff11484a70eee0b9a2143fb1f42ea8030a6))
* **popup:** prevent double scrollbars in popup layout ([83bb22d](https://github.com/qixing-jk/all-api-hub/commit/83bb22dac049c19dc77f4e7c7bc346910afa68bb))

## [3.16.0](https://github.com/qixing-jk/all-api-hub/compare/v3.15.1...v3.16.0) (2026-02-07)


### Features

* add toggle for today's cashflow stats ([#441](https://github.com/qixing-jk/all-api-hub/issues/441)) ([e8f07e6](https://github.com/qixing-jk/all-api-hub/commit/e8f07e6eb1b1aac6b3291b8237678d3e67347dab))
* **api:** support Sub2API site type and balance enquiry ([#438](https://github.com/qixing-jk/all-api-hub/issues/438)) ([ab27652](https://github.com/qixing-jk/all-api-hub/commit/ab27652207e22be09d2597f7befd531654ce86ed))
* **sub2api:** add refresh-token auth for extension-managed sessions ([#443](https://github.com/qixing-jk/all-api-hub/issues/443)) ([9378d2b](https://github.com/qixing-jk/all-api-hub/commit/9378d2bd3e2f5e57a58627c85f42d3baeb96eb78))

## [3.15.1](https://github.com/qixing-jk/all-api-hub/compare/v3.15.0...v3.15.1) (2026-02-06)


### Bug Fixes

* ensure MV3 service worker stability during async operations ([#434](https://github.com/qixing-jk/all-api-hub/issues/434)) ([bdaa142](https://github.com/qixing-jk/all-api-hub/commit/bdaa1425e541c9023b511312509847c61fb0f3bc))

## [3.15.0](https://github.com/qixing-jk/all-api-hub/compare/v3.14.0...v3.15.0) (2026-02-06)


### Features

* **bookmarks:** add bookmark management and sync support ([#429](https://github.com/qixing-jk/all-api-hub/issues/429)) ([e148bfc](https://github.com/qixing-jk/all-api-hub/commit/e148bfca8ac80899f453eaa86899f5cd69add81e))


### Bug Fixes

* **accountStorage:** remove redundant income fetch logic ([6476e0d](https://github.com/qixing-jk/all-api-hub/commit/6476e0d15ad61c9e0f43f80749670c759176d82f))
* **preferences:** enforce minimum auto-refresh intervals ([#432](https://github.com/qixing-jk/all-api-hub/issues/432)) ([59390fa](https://github.com/qixing-jk/all-api-hub/commit/59390fa19266cc43239bf5429ad434c4f661b942))

## [3.14.0](https://github.com/qixing-jk/all-api-hub/compare/v3.13.0...v3.14.0) (2026-02-05)


### Features

* add quick Web AI API Functionality Availability Test and shared content script part ([#428](https://github.com/qixing-jk/all-api-hub/issues/428)) ([98cc526](https://github.com/qixing-jk/all-api-hub/commit/98cc5262849211aa28b59dffcde12642bca8e55a))
* **auto-checkin:** add hint for closed temporary tabs ([bed56b6](https://github.com/qixing-jk/all-api-hub/commit/bed56b67c8c92d760374d10f78d2681552a8ca50))
* **auto-checkin:** add troubleshooting hints for invalid access token ([#426](https://github.com/qixing-jk/all-api-hub/issues/426)) ([5bad4d6](https://github.com/qixing-jk/all-api-hub/commit/5bad4d6a1b843fbde3bb5efafb348ff6c5911a78))


### Bug Fixes

* **webdav:** migrate auto-sync from timers to alarms API ([#424](https://github.com/qixing-jk/all-api-hub/issues/424)) ([792587e](https://github.com/qixing-jk/all-api-hub/commit/792587e6f9fa24a77ad8da59ffb27f078d021f98))

## [3.13.0](https://github.com/qixing-jk/all-api-hub/compare/v3.12.0...v3.13.0) (2026-02-03)


### Features

* **check-in:** add lastDetectedAt timestamp for stale status detection ([#422](https://github.com/qixing-jk/all-api-hub/issues/422)) ([86754bc](https://github.com/qixing-jk/all-api-hub/commit/86754bcf5b167ee54e34fb84a80405b8084cf36f))
* **ui:** migrate MultiSelect to CompactMultiSelect ([#419](https://github.com/qixing-jk/all-api-hub/issues/419)) ([13d1919](https://github.com/qixing-jk/all-api-hub/commit/13d191965994ca3319a4727497b00410a93cacaa))


### Bug Fixes

* **apiService/veloera:** add account data refresh and check-in logic ([3c479ab](https://github.com/qixing-jk/all-api-hub/commit/3c479abb9967405eaf17fb10b6b78cb50d1afff9))
* **cookieHelper:** remove cookie caching mechanism ([e76ceb7](https://github.com/qixing-jk/all-api-hub/commit/e76ceb7c84b1cf2dad307db6fc840ceeb64f1760))

## [3.12.0](https://github.com/qixing-jk/all-api-hub/compare/v3.11.0...v3.12.0) (2026-02-02)


### Features

* add Kilo Code settings export capability ([#418](https://github.com/qixing-jk/all-api-hub/issues/418)) ([6d6deea](https://github.com/qixing-jk/all-api-hub/commit/6d6deeaad0c84ab9895c30a3df273ee907815ef7))
* **ui:** improve empty state handling in SearchableSelect ([cfb354b](https://github.com/qixing-jk/all-api-hub/commit/cfb354bed36c4ff64fbf093f2f461b943174dcb7))


### Bug Fixes

* **AccountList:** prevent site name overflow in account list items ([74af6d3](https://github.com/qixing-jk/all-api-hub/commit/74af6d3f75e7a9126192819a43226f93c4e4e5b7))
* **CopyKeyDialog:** simplify dialog footer styling ([2112a4b](https://github.com/qixing-jk/all-api-hub/commit/2112a4b043782886c9c88b3648cc2c5c85a7f0f0))
* **ui:** prevent overflow of long option labels in select ([fbeafab](https://github.com/qixing-jk/all-api-hub/commit/fbeafab913695b6f044d05da0c8cbb685018a5d8))

## [3.11.0](https://github.com/qixing-jk/all-api-hub/compare/v3.10.0...v3.11.0) (2026-02-01)


### Features

* **channel-dialog:** replace error toast with warning dialog ([#412](https://github.com/qixing-jk/all-api-hub/issues/412)) ([c48e175](https://github.com/qixing-jk/all-api-hub/commit/c48e17534c283d88b84e7e9c6bd83c5f8c2a8f0e))


### Bug Fixes

* **AccountManagement:** prevent text overflow with truncate ([c2b2646](https://github.com/qixing-jk/all-api-hub/commit/c2b264602b0592675054ad095e201b0384ad7709))

## [3.10.0](https://github.com/qixing-jk/all-api-hub/compare/v3.9.0...v3.10.0) (2026-01-30)


### Features

* **AccountManagement:** allow opening account site in same incognito window ([5057f1a](https://github.com/qixing-jk/all-api-hub/commit/5057f1a639aa5d115c75afebf83a0798c2cb3a25))
* **AccountManagement:** allow site links for disabled accounts ([522816b](https://github.com/qixing-jk/all-api-hub/commit/522816b9fc19fdc5b1c83b405160d7494173eab8))
* support CAP checkpoint in temp-window protection bypass ([#408](https://github.com/qixing-jk/all-api-hub/issues/408)) ([a762a4e](https://github.com/qixing-jk/all-api-hub/commit/a762a4ec90a198ef5c41b46bd733fb1bf1611a2f))
* **usage-analytics:** show site name instead of username for single accounts ([0508105](https://github.com/qixing-jk/all-api-hub/commit/05081058da43aa01fea1b43223b87af25484d436))


### Bug Fixes

* **redemptionAssist:** prioritize clipboard over innerText extraction ([318996c](https://github.com/qixing-jk/all-api-hub/commit/318996c71918abd9546e9bca06667bbfa1b84d1a))
* **test:** resolve pnpm compile errors by adding missing fields ([44491d6](https://github.com/qixing-jk/all-api-hub/commit/44491d6f8f04acf0855f161809c22c7bc575bd02))
* **toaster:** update z-index to ensure toaster appears above all elements ([08226da](https://github.com/qixing-jk/all-api-hub/commit/08226da0b1186eec6e7d1a7ff592df157e046e22))

## [3.9.0](https://github.com/qixing-jk/all-api-hub/compare/v3.8.0...v3.9.0) (2026-01-28)


### Features

* **account:** add manual balance (USD) override for quota ([#388](https://github.com/qixing-jk/all-api-hub/issues/388)) ([7a921b4](https://github.com/qixing-jk/all-api-hub/commit/7a921b49fdc3376f29a647856ec70f681a8cdff8))
* **accounts:** add per-account “Exclude from Total Balance” toggle ([#404](https://github.com/qixing-jk/all-api-hub/issues/404)) ([69d8378](https://github.com/qixing-jk/all-api-hub/commit/69d8378d7f59e002f274502704c952285dbdf717))
* add option to disable changelog open after update ([#406](https://github.com/qixing-jk/all-api-hub/issues/406)) ([1c185f0](https://github.com/qixing-jk/all-api-hub/commit/1c185f076f151a2d54d9073ff65fcbc022fd09da))
* **auto-checkin:** add UI refresh after execution completes ([#405](https://github.com/qixing-jk/all-api-hub/issues/405)) ([1ee68d7](https://github.com/qixing-jk/all-api-hub/commit/1ee68d7e227ca265812b545332fc2459804f9411))
* Centralize runtime message action IDs/prefixes and migrate routing to typed constants ([#397](https://github.com/qixing-jk/all-api-hub/issues/397)) ([690dcc7](https://github.com/qixing-jk/all-api-hub/commit/690dcc7e18f01d7972006cd6d0a3873b08957c1c))
* **logging:** add unified logger and user-controlled console log settings ([#401](https://github.com/qixing-jk/all-api-hub/issues/401)) ([f4c4730](https://github.com/qixing-jk/all-api-hub/commit/f4c4730ef9434ca61a0ed0ae8b5ea52297ec2b72))


### Bug Fixes

* **ci:** resolve PR number reliably for forked PR workflows ([a95b190](https://github.com/qixing-jk/all-api-hub/commit/a95b1906acff7842617c26b60ef7e4dca75d447b))
* **useModelData:** prevent premature all-accounts pricing fetch ([1ebc82f](https://github.com/qixing-jk/all-api-hub/commit/1ebc82fd4ac88e4198e62d3ca6ec5ef79cfc5a88))


### Reverts

* simplify wxt.config.ts manifest logic ([52616b6](https://github.com/qixing-jk/all-api-hub/commit/52616b6ed8189ca470f2a4700a874bbd627ecee5))

## [3.8.0](https://github.com/qixing-jk/all-api-hub/compare/v3.7.0...v3.8.0) (2026-01-26)


### Features

* **usage-history:** add usage analytics dashboard and sync system ([#376](https://github.com/qixing-jk/all-api-hub/issues/376)) ([c21138e](https://github.com/qixing-jk/all-api-hub/commit/c21138ea4d97a1c599a141555610258cdd3c34cc))

## [3.7.0](https://github.com/qixing-jk/all-api-hub/compare/v3.6.0...v3.7.0) (2026-01-23)


### Features

* **account:** add income field to sorting options ([e2f7d8c](https://github.com/qixing-jk/all-api-hub/commit/e2f7d8cd72b5ff3d21111b61030830625296fab1))
* Implement auto-checkin UI-open pre-trigger feature ([#392](https://github.com/qixing-jk/all-api-hub/issues/392)) ([60a855b](https://github.com/qixing-jk/all-api-hub/commit/60a855b7161dc3425e60509e9e51088952e25d2c))
* **sorting:** add disabled account sorting criterion ([#386](https://github.com/qixing-jk/all-api-hub/issues/386)) ([3fdd779](https://github.com/qixing-jk/all-api-hub/commit/3fdd779be152be37d18d541e4a4a076d7074e9c2))


### Bug Fixes

* **auto-checkin:** run once per local day; retry only failed accounts ([#390](https://github.com/qixing-jk/all-api-hub/issues/390)) ([29eff91](https://github.com/qixing-jk/all-api-hub/commit/29eff91ebab5e911c43ebf4c0d0f97441d686071))
* Rename BalanceType to DashboardTabType and update related i18n ([#383](https://github.com/qixing-jk/all-api-hub/issues/383)) ([4931dd6](https://github.com/qixing-jk/all-api-hub/commit/4931dd657d0ab9db2209d28935b500999aeb6991))

## [3.6.0](https://github.com/qixing-jk/all-api-hub/compare/v3.5.2...v3.6.0) (2026-01-21)


### Features

* **dev:** add dev branding for local builds ([#380](https://github.com/qixing-jk/all-api-hub/issues/380)) ([ee9e8b6](https://github.com/qixing-jk/all-api-hub/commit/ee9e8b60f24c254137e37d0f891a91bd5572dfff))
* Implement account disable/enable functionality with UI and scheduler support ([#378](https://github.com/qixing-jk/all-api-hub/issues/378)) ([1ac83ed](https://github.com/qixing-jk/all-api-hub/commit/1ac83ed70c4d2a27c1039d4288d425a0376a4bd7))
* Implement global tag management and UI improvements ([#381](https://github.com/qixing-jk/all-api-hub/issues/381)) ([3f32fb1](https://github.com/qixing-jk/all-api-hub/commit/3f32fb1ff6b04658794165a691a2011b4880cfa1))
* **popup:** display app version in header with changelog link ([#379](https://github.com/qixing-jk/all-api-hub/issues/379)) ([6e8b789](https://github.com/qixing-jk/all-api-hub/commit/6e8b7896f955d9375029235e273cf2b3bc87d650))
* **ui:** add model selection with upstream API support in CCSwitch export ([#374](https://github.com/qixing-jk/all-api-hub/issues/374)) ([d844f16](https://github.com/qixing-jk/all-api-hub/commit/d844f16d581aa62edf272b14797e9be3b8ee8b24))

## [3.5.2](https://github.com/qixing-jk/all-api-hub/compare/v3.5.1...v3.5.2) (2026-01-16)


### Bug Fixes

* **money:** implement small value floor strategy for UI display ([#367](https://github.com/qixing-jk/all-api-hub/issues/367)) ([3d930bf](https://github.com/qixing-jk/all-api-hub/commit/3d930bf4fbf1ee1e17bbbdcb361769fda277ceb1))

## [3.5.1](https://github.com/qixing-jk/all-api-hub/compare/v3.5.0...v3.5.1) (2026-01-16)


### Bug Fixes

* **AccountManagement:** handle null account in CopyKeyDialog ([da2a9e2](https://github.com/qixing-jk/all-api-hub/commit/da2a9e26b06cf7d3ddc335cd9ca6daecfd26c3f1))

## [3.5.0](https://github.com/qixing-jk/all-api-hub/compare/v3.4.0...v3.5.0) (2026-01-15)


### Features

* **account:** add auto-detect slow hint alert ([#357](https://github.com/qixing-jk/all-api-hub/issues/357)) ([c300ab6](https://github.com/qixing-jk/all-api-hub/commit/c300ab68bdd592fd346f2828c37a721ca7fd23ce))
* **account:** add new window support for external check-ins ([#356](https://github.com/qixing-jk/all-api-hub/issues/356)) ([ec292df](https://github.com/qixing-jk/all-api-hub/commit/ec292df1e91a1b54dcf9a873c06e75f486949c1e))


### Bug Fixes

* **account:** refactor external check-in flow to background service ([#354](https://github.com/qixing-jk/all-api-hub/issues/354)) ([28a990d](https://github.com/qixing-jk/all-api-hub/commit/28a990d9b1181347c2a0fe447ae929c78fdf9f47))

## [3.4.0](https://github.com/qixing-jk/all-api-hub/compare/v3.3.0...v3.4.0) (2026-01-13)


### Features

* **cli-proxy:** enhance model mapping with upstream model selection ([#352](https://github.com/qixing-jk/all-api-hub/issues/352)) ([0f6799a](https://github.com/qixing-jk/all-api-hub/commit/0f6799aca387ac4be891277566694707b5f9028b))


### Bug Fixes

* **api:** ensure consistent sk- prefix for API keys ([#347](https://github.com/qixing-jk/all-api-hub/issues/347)) ([6d5a9eb](https://github.com/qixing-jk/all-api-hub/commit/6d5a9eb7d4a13822b9013ae3861f0ba2a9ab7f8f))
* **deps:** enforce Electron rebuild via pnpm onlyBuiltDependencies ([c8e50df](https://github.com/qixing-jk/all-api-hub/commit/c8e50df2b0b29bd37f8dda25f68d0f647dc3020b))

## [3.3.0](https://github.com/qixing-jk/all-api-hub/compare/v3.2.0...v3.3.0) (2026-01-11)


### Features

* **auto-checkin:** enhance account identification with username ([9b5b4ca](https://github.com/qixing-jk/all-api-hub/commit/9b5b4ca90415dcfbaf75d9c8694be1b5f87846e9))
* **navigation:** add bulk external check-in functionality ([#344](https://github.com/qixing-jk/all-api-hub/issues/344)) ([bd38d62](https://github.com/qixing-jk/all-api-hub/commit/bd38d62f0d5420337b19b484b291eee9833a54ef))
* remove max cap for min refresh interval ([99a1ce1](https://github.com/qixing-jk/all-api-hub/commit/99a1ce1cf0adf86b6f6a4522a040c15a0210a4e3))


### Bug Fixes

* **content:** restrict clipboard read to likely copy action targets ([0bdf70c](https://github.com/qixing-jk/all-api-hub/commit/0bdf70c57e03558e824d397e3b6a7f1965807712))
* **redemptionAssist:** validate all redemption codes before prompting ([#343](https://github.com/qixing-jk/all-api-hub/issues/343)) ([ec3c18e](https://github.com/qixing-jk/all-api-hub/commit/ec3c18ea6c893e796a961e3963a37bd77ef479eb))
* **service:** implement atomic storage operations with write locks ([#345](https://github.com/qixing-jk/all-api-hub/issues/345)) ([5061d67](https://github.com/qixing-jk/all-api-hub/commit/5061d6792b81023af68ce808c36028f262a72fed))
* **ui:** update model name copy functionality and locales ([0e1a27a](https://github.com/qixing-jk/all-api-hub/commit/0e1a27a80a1e828f3508b0300083bf4174d03720))

## [3.2.0](https://github.com/qixing-jk/all-api-hub/compare/v3.1.1...v3.2.0) (2026-01-08)


### Features

* add CLI support verification feature ([#337](https://github.com/qixing-jk/all-api-hub/issues/337)) ([1cff4de](https://github.com/qixing-jk/all-api-hub/commit/1cff4dee3616b76df5f3ec4c30f95d51eea8780b))
* AI API verification with multi-provider support ([#336](https://github.com/qixing-jk/all-api-hub/issues/336)) ([32b7028](https://github.com/qixing-jk/all-api-hub/commit/32b7028bc13b821015a63b6a3ee967eac5550df9))
* extension store detection and about page CTAs ([#334](https://github.com/qixing-jk/all-api-hub/issues/334)) ([21c68ad](https://github.com/qixing-jk/all-api-hub/commit/21c68ad5ca4e3488cabe2e6cbeb3b15e0b672caa))


### Bug Fixes

* **api:** include error message in health status responses ([41b4b34](https://github.com/qixing-jk/all-api-hub/commit/41b4b34243851b5b18067af96f7c6e9ad2bc0c64))
* **ui:** hide side panel button when inside side panel ([f312ee6](https://github.com/qixing-jk/all-api-hub/commit/f312ee63d87199860fad4a330705b5150329d4eb))

## [3.1.1](https://github.com/qixing-jk/all-api-hub/compare/v3.1.0...v3.1.1) (2026-01-06)


### Bug Fixes

* **manifest:** update host permissions to &lt;all_urls&gt; ([f1b2d3a](https://github.com/qixing-jk/all-api-hub/commit/f1b2d3a6ad88e6e65d4f17cd13e7b8a9813209bb))

## [3.1.0](https://github.com/qixing-jk/all-api-hub/compare/v3.0.0...v3.1.0) (2026-01-05)


### Features

* Add admin credentials guidance to API settings ([#327](https://github.com/qixing-jk/all-api-hub/issues/327)) ([f655954](https://github.com/qixing-jk/all-api-hub/commit/f6559549d1b3c5d9ea0f66a4aeeef4400f0cab17))
* **redemptionAssist:** add batch redemption support with per-code retry ([#329](https://github.com/qixing-jk/all-api-hub/issues/329)) ([9831abb](https://github.com/qixing-jk/all-api-hub/commit/9831abbdcf672efdb821de91cb2a404148ea6cfd))

## [3.0.0](https://github.com/qixing-jk/all-api-hub/compare/v2.39.0...v3.0.0) (2026-01-04)


### Features

* **accounts:** implement multi-account cookie authentication ([#290](https://github.com/qixing-jk/all-api-hub/issues/290)) ([e1a6b73](https://github.com/qixing-jk/all-api-hub/commit/e1a6b739dfe4134c4b99e68d2dc35d327c17e70c))
* Add CLI proxy model configuration and UI components ([#322](https://github.com/qixing-jk/all-api-hub/issues/322)) ([0ce135c](https://github.com/qixing-jk/all-api-hub/commit/0ce135c2ee404f3ed047334b89da89a6d1019802))
* **config:** migrate check-in to dual status tracking ([#325](https://github.com/qixing-jk/all-api-hub/issues/325)) ([c38622f](https://github.com/qixing-jk/all-api-hub/commit/c38622fcc469d0a1967f5c46b54a7fc1f0b4a902))


### Bug Fixes

* **router:** update check-in path for NEW_API site ([dcc2adf](https://github.com/qixing-jk/all-api-hub/commit/dcc2adf25f2e7e4a1de04be98900f66a5c6f58a9))


### Miscellaneous Chores

* release 3.0.0 ([74f90b5](https://github.com/qixing-jk/all-api-hub/commit/74f90b5cb1064aa1f75194b58613bda99e4961a0))

## [2.39.0](https://github.com/qixing-jk/all-api-hub/compare/v2.38.0...v2.39.0) (2026-01-03)


### Features

* **account:** detect site check-in support during refresh ([#315](https://github.com/qixing-jk/all-api-hub/issues/315)) ([8aaa47a](https://github.com/qixing-jk/all-api-hub/commit/8aaa47ab3d9ab303de06fbf6f717316f7df149f2))
* Add version info and changelog access improvements ([#317](https://github.com/qixing-jk/all-api-hub/issues/317)) ([c85c910](https://github.com/qixing-jk/all-api-hub/commit/c85c910853697a76cf6b85641b189f478471350d))

## [2.38.0](https://github.com/qixing-jk/all-api-hub/compare/v2.37.0...v2.38.0) (2026-01-03)


### Features

* **account:** support reordering within pinned accounts ([#311](https://github.com/qixing-jk/all-api-hub/issues/311)) ([952f9a5](https://github.com/qixing-jk/all-api-hub/commit/952f9a56421d73a31fe2d14c289678ae481f321d))
* **content:** add keyboard navigation to account select toast ([#309](https://github.com/qixing-jk/all-api-hub/issues/309)) ([5eff885](https://github.com/qixing-jk/all-api-hub/commit/5eff8857a95f3e0174991bd8e34ea04046dc792a))
* **content:** add shield bypass UI prompt for temp windows ([#312](https://github.com/qixing-jk/all-api-hub/issues/312)) ([10aaad9](https://github.com/qixing-jk/all-api-hub/commit/10aaad979511b88fb7cf13abd6816b5fe86b8bd9))
* **shield-bypass:** add composite mode and make it default ([#313](https://github.com/qixing-jk/all-api-hub/issues/313)) ([9ce9616](https://github.com/qixing-jk/all-api-hub/commit/9ce9616396870dddd713b41860f825778dc1bb15))
* support new-api check-in ([#314](https://github.com/qixing-jk/all-api-hub/issues/314)) ([1d9ac54](https://github.com/qixing-jk/all-api-hub/commit/1d9ac5445175d081ecb82931b938bb886388e8d3))

## [2.37.0](https://github.com/qixing-jk/all-api-hub/compare/v2.36.0...v2.37.0) (2026-01-01)


### Features

* **navigation:** add cross-page navigation between channels and sync ([#307](https://github.com/qixing-jk/all-api-hub/issues/307)) ([cb9ab3e](https://github.com/qixing-jk/all-api-hub/commit/cb9ab3e79f7e2ea2864c67821b98f9d32cb32f96))
* **redemptionAssist:** add relaxed code validation support ([#305](https://github.com/qixing-jk/all-api-hub/issues/305)) ([706237e](https://github.com/qixing-jk/all-api-hub/commit/706237ea0d3d1caba7c3e4fd8023c31dc2344cde))


### Bug Fixes

* **background:** make context menu setup async and prevent duplicates ([16a502a](https://github.com/qixing-jk/all-api-hub/commit/16a502a5b7d70b52d3cfd2a17f8832a8023be57c))

## [2.36.0](https://github.com/qixing-jk/all-api-hub/compare/v2.35.1...v2.36.0) (2025-12-31)


### Features

* **managedSiteModelSync:** add auto-sync overview card ([#302](https://github.com/qixing-jk/all-api-hub/issues/302)) ([51d5569](https://github.com/qixing-jk/all-api-hub/commit/51d55692e892053f843e83737eb6e49e819dafcf))


### Bug Fixes

* **modelSync:** avoid duplicate alarm creation on setup ([#300](https://github.com/qixing-jk/all-api-hub/issues/300)) ([386ef21](https://github.com/qixing-jk/all-api-hub/commit/386ef218f86d73a9c3b9a257841ab264f35d5d52))

## [2.35.1](https://github.com/qixing-jk/all-api-hub/compare/v2.35.0...v2.35.1) (2025-12-30)


### Bug Fixes

* **autoCheckin:** reuse existing alarm on scheduler restart and ensure next run is always scheduled ([#295](https://github.com/qixing-jk/all-api-hub/issues/295)) ([f35c60f](https://github.com/qixing-jk/all-api-hub/commit/f35c60f9d1efcff2e74ad5546362df513add4541))
* **ui:** prevent modal content overflow and improve layout ([e117735](https://github.com/qixing-jk/all-api-hub/commit/e117735b12ea2a79c82bca5912f96f9a297d719e))
* **ui:** remove unnecessary padding from form actions ([1297ac9](https://github.com/qixing-jk/all-api-hub/commit/1297ac902a0e624ba2fd4b738ae18fc2114ac808))

## [2.35.0](https://github.com/qixing-jk/all-api-hub/compare/v2.34.0...v2.35.0) (2025-12-28)


### Features

* add optional clipboard read permission for reminding redemption when copying any possible redemption code ([#292](https://github.com/qixing-jk/all-api-hub/issues/292)) ([5966289](https://github.com/qixing-jk/all-api-hub/commit/5966289b6099795e37af989fc0da64398f2fdc8d))
* **user-preferences:** add cdk.linux.do to default redemption URL whitelist ([a2ee154](https://github.com/qixing-jk/all-api-hub/commit/a2ee1545d71b174f9b12f6c9ad710784bed7e514))

## [2.34.0](https://github.com/qixing-jk/all-api-hub/compare/v2.33.0...v2.34.0) (2025-12-25)


### Features

* add toolbar icon behavior setting (popup/sidepanel) ([#284](https://github.com/qixing-jk/all-api-hub/issues/284)) ([7285b55](https://github.com/qixing-jk/all-api-hub/commit/7285b555acce8a8a05113584f353bf762737376e))


### Bug Fixes

* **accountStorage:** ensure type-safe comparison for account IDs ([44f4177](https://github.com/qixing-jk/all-api-hub/commit/44f4177a7af147f7e229a14c729f4e1e1372562a))
* make sure all temp context is closed ([#286](https://github.com/qixing-jk/all-api-hub/issues/286)) ([1fbbedd](https://github.com/qixing-jk/all-api-hub/commit/1fbbedd724be83a5dd20d882c2e0dd0290dee4b6))

## [2.33.0](https://github.com/qixing-jk/all-api-hub/compare/v2.32.0...v2.33.0) (2025-12-24)


### Features

* add temp context mode for shield bypass ([#279](https://github.com/qixing-jk/all-api-hub/issues/279)) ([aa045c3](https://github.com/qixing-jk/all-api-hub/commit/aa045c34f9ecc475e9afb842edef35e87ba178a3))
* **api:** internationalize error messages in API utilities ([20a4c91](https://github.com/qixing-jk/all-api-hub/commit/20a4c9149a63539a20dadfa4ccdfde2147ebe046))
* **detectSiteType:** add temp window rendered title detection ([#282](https://github.com/qixing-jk/all-api-hub/issues/282)) ([df203d7](https://github.com/qixing-jk/all-api-hub/commit/df203d764f292a554e7846cd44fa7275daae9d65))
* **permissions:** add optional permission state tracking ([#283](https://github.com/qixing-jk/all-api-hub/issues/283)) ([6b98f69](https://github.com/qixing-jk/all-api-hub/commit/6b98f6974394074b8f9d66361bb685c87637f72a))


### Bug Fixes

* add validation messages for refresh interval settings ([ccd2ff1](https://github.com/qixing-jk/all-api-hub/commit/ccd2ff18b1f603a9c8eff7e1d3bd9aac2d4a9de2))
* **react-devtools:** use devDependency react-devtools instead of global ([b616bc1](https://github.com/qixing-jk/all-api-hub/commit/b616bc10432cb6de65f3171d61a65a0459bdaad0))

## [2.32.0](https://github.com/qixing-jk/all-api-hub/compare/v2.31.0...v2.32.0) (2025-12-23)


### Features

* **model-redirect:** support hyphen/dot version equivalence ([463f789](https://github.com/qixing-jk/all-api-hub/commit/463f7899fd5f45801142a9bd500e6f2de9f93d20))
* **redemption:** add context menu for selection redemption ([bd95033](https://github.com/qixing-jk/all-api-hub/commit/bd95033c2a079468c820b44f0fe1c36241453966))
* **user-preferences:** default enable auto checkin and extend time window ([973785d](https://github.com/qixing-jk/all-api-hub/commit/973785dbcb48bda31d684688261d3443ca7de576))

## [2.31.0](https://github.com/qixing-jk/all-api-hub/compare/v2.30.0...v2.31.0) (2025-12-18)


### Features

* add declarativeNetRequestWithHostAccess for temp window cookie isolation ([#272](https://github.com/qixing-jk/all-api-hub/issues/272)) ([d73409a](https://github.com/qixing-jk/all-api-hub/commit/d73409acc229244561d70e576bd8f3f76320d940))
* **auto-checkin:** add quick run check-in functionality from popup ([#276](https://github.com/qixing-jk/all-api-hub/issues/276)) ([169aaf6](https://github.com/qixing-jk/all-api-hub/commit/169aaf661c905b9f1a09c57189a918bd50b4a9bb))
* **preferences:** add URL whitelist for redemption assist ([#274](https://github.com/qixing-jk/all-api-hub/issues/274)) ([dfbb754](https://github.com/qixing-jk/all-api-hub/commit/dfbb75416987f8b99b741b267628386c6da9339e))

## [2.30.0](https://github.com/qixing-jk/all-api-hub/compare/v2.29.0...v2.30.0) (2025-12-18)


### Features

* **api:** add wong check-in support ([#270](https://github.com/qixing-jk/all-api-hub/issues/270)) ([72bfd68](https://github.com/qixing-jk/all-api-hub/commit/72bfd689af545e0af8a76c6c017d13d4947dbfc4))
* **auto-checkin:** add AnyRouter check-in support ([#269](https://github.com/qixing-jk/all-api-hub/issues/269)) ([16ed3e6](https://github.com/qixing-jk/all-api-hub/commit/16ed3e6a650b50eb144ad5add64725c6a5e5d2c4))
* **content:** implement Cloudflare better challenge detection ([#264](https://github.com/qixing-jk/all-api-hub/issues/264)) ([3def779](https://github.com/qixing-jk/all-api-hub/commit/3def7793fe0da2d5303d20824898eb01f21cacbe))
* **WebDAV:** Encrypt backups, add decrypt-retry modal, and preserve WebDAV config on WebDAV restore ([#267](https://github.com/qixing-jk/all-api-hub/issues/267)) ([c6852ba](https://github.com/qixing-jk/all-api-hub/commit/c6852ba6ac28c331b3f59a0b8cd5e29b1d19de12))

## [2.29.0](https://github.com/qixing-jk/all-api-hub/compare/v2.28.0...v2.29.0) (2025-12-16)


### Features

* add Claude Code Router integration ([#260](https://github.com/qixing-jk/all-api-hub/issues/260)) ([9a681e2](https://github.com/qixing-jk/all-api-hub/commit/9a681e29184c1755606f1f2cd158516e4b4c3177))


### Bug Fixes

* **accountOperations:** ensure site cookie interception during auto-detect ([#257](https://github.com/qixing-jk/all-api-hub/issues/257)) ([45b3271](https://github.com/qixing-jk/all-api-hub/commit/45b327125e18c823d9eedb0317ea9515ae2af467))
* **ui:** center empty state content in Firefox ([1e23cee](https://github.com/qixing-jk/all-api-hub/commit/1e23cee4af87456e7938930a67b7aa428f12ec17)), closes [#261](https://github.com/qixing-jk/all-api-hub/issues/261)
* **ui:** migrate Switch components to custom implementation ([#263](https://github.com/qixing-jk/all-api-hub/issues/263)) ([5b2c607](https://github.com/qixing-jk/all-api-hub/commit/5b2c60761be0a89b1b3e4e660ecf1ef1b3d008c4))

## [2.28.0](https://github.com/qixing-jk/all-api-hub/compare/v2.27.0...v2.28.0) (2025-12-14)


### Features

* add managed site service for flexible API integration ([e6dd7cb](https://github.com/qixing-jk/all-api-hub/commit/e6dd7cb6d297adfec6fc5ae212ed439f6fc47330))
* **api:** add explicit site type hinting for API functions ([7e95ac9](https://github.com/qixing-jk/all-api-hub/commit/7e95ac9584d096f94a0285ec968389766af76cbc))
* **api:** add Veloera service integration ([1b66d98](https://github.com/qixing-jk/all-api-hub/commit/1b66d9879b5ccf8893e6cbc3a6fec435821199f0))
* **apiService:** add Veloera site support ([626198e](https://github.com/qixing-jk/all-api-hub/commit/626198e990a8a1d7f87af09dc64a886dcebe51b3))
* **channel-dialog:** improve i18n implementation ([0a5bbfa](https://github.com/qixing-jk/all-api-hub/commit/0a5bbfac0a059ad4a53336a581687b82783d7010))
* **i18n:** add Veloera settings field translations ([88d62f1](https://github.com/qixing-jk/all-api-hub/commit/88d62f13fb03f93f1065901ead3cdcb78a1c9f38))
* **i18n:** internationalize no channels error message ([809e253](https://github.com/qixing-jk/all-api-hub/commit/809e25377f8ea94e3c5905920467566370e9321a))
* **i18n:** remove hardcoded default values from translation calls ([08b1f15](https://github.com/qixing-jk/all-api-hub/commit/08b1f15e36add53c00365f4dbce0c8d04a925bb7))
* **i18n:** remove hardcoded namespaces from i18n config ([48c69b1](https://github.com/qixing-jk/all-api-hub/commit/48c69b1671fc05694217abd45c875bc54350fd59))
* **i18n:** remove unused New API related translations ([6eb140c](https://github.com/qixing-jk/all-api-hub/commit/6eb140c0f65ee60e9fb03ce6dce0c91c80b50119))
* **i18n:** update setting key from 'newApi' to 'managedSite' ([37b39e4](https://github.com/qixing-jk/all-api-hub/commit/37b39e4b60df9358b5ac3278ff612cf0780f7c63))
* **i18n:** update terminology from "New API" to "managed site" ([3e8cbba](https://github.com/qixing-jk/all-api-hub/commit/3e8cbbabad9f75965b81fd1f77c037816c8df544))
* **i18n:** update zh_CN locale for consistent terminology ([74e36b6](https://github.com/qixing-jk/all-api-hub/commit/74e36b60c4315bce03f26a94ee605b487c21b4a0))
* **managed-site:** refactor to use unified managed site utilities ([7666214](https://github.com/qixing-jk/all-api-hub/commit/76662149b22b727279f77c287dd67249927437ae))
* **managedSiteTab:** update section IDs for managed site components ([7005e01](https://github.com/qixing-jk/all-api-hub/commit/7005e0167c67012836d95abd9cfd9095444f6b04))
* **model-sync:** update alarm name and related log messages ([18dc977](https://github.com/qixing-jk/all-api-hub/commit/18dc977070d88c254e2635f764d1ed12833bca6e))
* **model-sync:** update message type for managed site sync progress ([6dc9fea](https://github.com/qixing-jk/all-api-hub/commit/6dc9feacc94e485a0417b0107aa161017c9c292e))
* **modelSync:** implement storage key migration for backward compatibility ([59bd0a2](https://github.com/qixing-jk/all-api-hub/commit/59bd0a2a78ccdda553cebac37780923a98028cb8))
* **newApiModelSync:** add siteType parameter for multi-site support ([6c82977](https://github.com/qixing-jk/all-api-hub/commit/6c82977490ca328db070e0e0c558fb7258ca688a))
* **options:** centralize menu item IDs in constants ([2148cf2](https://github.com/qixing-jk/all-api-hub/commit/2148cf2b4c94e5d2eb09e1b55df441fb4de9a2a0))
* **preferences:** add Veloera integration and site management ([fef3c55](https://github.com/qixing-jk/all-api-hub/commit/fef3c55400bd5a436f6b15e5bf52b9be940edc38))
* **preferences:** migrate model sync config from newApiModelSync to managedSiteModelSync ([b74408e](https://github.com/qixing-jk/all-api-hub/commit/b74408ee9aa12edf4f48dccdc7a604bacc60c46d))
* **settings:** update component IDs for managed site settings ([f0a004a](https://github.com/qixing-jk/all-api-hub/commit/f0a004a7f316e749c516949738448ddc590f2d1d))
* **ui:** add Veloera logo support for VELOERA site type ([a7ddfe1](https://github.com/qixing-jk/all-api-hub/commit/a7ddfe1e71505634ad4ce43b424137938bca3b7b))
* **ui:** improve sticky actions column in tables ([66b9792](https://github.com/qixing-jk/all-api-hub/commit/66b9792b3ef2b39b399d6e8a9db5d8182abc00b0))
* **veloera:** add channel CRUD operations ([92bf2ce](https://github.com/qixing-jk/all-api-hub/commit/92bf2ce19aa40c06f20e24d6f7cafda4ea8afa1c))


### Bug Fixes

* **i18n:** remove redundant fallback strings in translation calls ([7f684ae](https://github.com/qixing-jk/all-api-hub/commit/7f684ae0a2a0d3d7a82d80721e1f080b9992950d))
* **tests:** update deprecated API references to managedSite ([f7a5490](https://github.com/qixing-jk/all-api-hub/commit/f7a549093a945a1087f882daf99908fd0689478c))

## [2.27.0](https://github.com/qixing-jk/all-api-hub/compare/v2.26.0...v2.27.0) (2025-12-12)


### Features

* **account:** add health status codes for actionable UI ([3e53135](https://github.com/qixing-jk/all-api-hub/commit/3e5313520d7c8d77a9e500bf4ca2a4094e2f307d))
* **api:** add temp-window fallback health status indicators ([77bd8e4](https://github.com/qixing-jk/all-api-hub/commit/77bd8e450da51f43c5569813b183ae37cb0b49f4))
* **button:** update link text style for consistency ([adea02b](https://github.com/qixing-jk/all-api-hub/commit/adea02bd22eed6b164844b14ba16cc72a96db770))
* **i18n:** refine shield bypass descriptions for clarity ([1e6f6d3](https://github.com/qixing-jk/all-api-hub/commit/1e6f6d31648d859b4ef67fae8d8420a582accacb))
* **ui:** add dedicated protection bypass UI text variants ([6de709e](https://github.com/qixing-jk/all-api-hub/commit/6de709e3aa32dde15ab31b1c34848ca5fa53a52b))
* **user-preferences:** add temp-window fallback reminder system ([6db0460](https://github.com/qixing-jk/all-api-hub/commit/6db0460a002565599df08fa0d5ef00f70bb76bab))


### Bug Fixes

* **accountOperations:** ensure consistent token selection strategy ([67a0f4d](https://github.com/qixing-jk/all-api-hub/commit/67a0f4d467188f7ede71b139d940369b49d6c03f))
* **api:** make accessToken parameter optional in auth utils ([7292f96](https://github.com/qixing-jk/all-api-hub/commit/7292f96848324e614e0283be5638b96f3cb256dc))
* **button:** remove extra spacing conflicting with gap property ([108b2da](https://github.com/qixing-jk/all-api-hub/commit/108b2da8a7001db7ee0b91cf5b1f372bce2612ec))
* **i18n:** update settings path in localization files ([109b984](https://github.com/qixing-jk/all-api-hub/commit/109b984da7bd4d6b27fe3f15b75850d10e5b7863))
* **locales:** correct Firefox popup note in zh_CN settings ([b7ad39b](https://github.com/qixing-jk/all-api-hub/commit/b7ad39b6a43180d601e2d3fdf9728004726259db))
* **modelMetadata:** reset initPromise after initialization ([e7d4c13](https://github.com/qixing-jk/all-api-hub/commit/e7d4c13fdd692fe7bd4569ac1ae49dd72c550227))
* **types:** correct export syntax for TempWindowHealthStatusCode ([a32317c](https://github.com/qixing-jk/all-api-hub/commit/a32317caf921421358eeeb86c16d82c57d66da6a))
* **utils:** simplify Base64 encoding in cherryStudioURL ([dfb0e8e](https://github.com/qixing-jk/all-api-hub/commit/dfb0e8e9deb5ebce439932e609fa0f300e2e2824))


### Performance Improvements

* **utils:** extract enabled criteria sorting from comparator ([3bae3f9](https://github.com/qixing-jk/all-api-hub/commit/3bae3f98c9c5a7922efdc5ebc3304be0556c2358))

## [2.26.0](https://github.com/qixing-jk/all-api-hub/compare/v2.25.0...v2.26.0) (2025-12-05)


### Features

* **AccountManagement:** refactor account list item highlighting ([dde5899](https://github.com/qixing-jk/all-api-hub/commit/dde5899539803f70b1332260a84d37964270b255))
* **cache:** implement model pricing cache service ([2822098](https://github.com/qixing-jk/all-api-hub/commit/2822098991d005cf2f18db9df1fd30c62cb7296b))
* **model-list:** add account summary bar component ([5dee9c4](https://github.com/qixing-jk/all-api-hub/commit/5dee9c456b246414453bf4dcc3b47e368c3db8a6))
* **model-list:** replace callbacks with useEffect for query state ([5eb9116](https://github.com/qixing-jk/all-api-hub/commit/5eb9116f1d89d54e84cf07854978e940ddb5863e))
* **ModelList:** implement multi-account model pricing display ([b0d18eb](https://github.com/qixing-jk/all-api-hub/commit/b0d18ebb40dc692cf6430b1ff3603ce35f2f7668))
* **models:** refactor account filtering to preserve count statistics ([418df9d](https://github.com/qixing-jk/all-api-hub/commit/418df9dce60d107e2859f29b9dcabefb09f9e11d))
* **ui:** add Command and Dialog components ([853b015](https://github.com/qixing-jk/all-api-hub/commit/853b01558ebf57109ddf94181302d6dcd054bf02))
* **ui:** add searchable select component ([749e620](https://github.com/qixing-jk/all-api-hub/commit/749e620ffa23aa9323159541e622660e63c59975))
* **ui:** refactor input component styling ([ccc5676](https://github.com/qixing-jk/all-api-hub/commit/ccc56765f953539bbe61ccfe6caa54d1dd66ae47))
* **ui:** replace Select components with SearchableSelect ([7917033](https://github.com/qixing-jk/all-api-hub/commit/7917033f458523961853313180ff4e2ebe76625f))


### Bug Fixes

* **tests:** update LinkCard button variant class names ([781f3e6](https://github.com/qixing-jk/all-api-hub/commit/781f3e6ee0068cd7127c61b308df0e3bfb82b95d))
* **ui:** add customizable spinner props to button component ([f611505](https://github.com/qixing-jk/all-api-hub/commit/f6115052e7d4c7b2b573b0f5714b4a8b4ed5a28e))
* update utils alias path in components.json ([06c3588](https://github.com/qixing-jk/all-api-hub/commit/06c35887972363f245fe2b2dcd6bcfd21402fcf6))

## [2.25.0](https://github.com/qixing-jk/all-api-hub/compare/v2.24.0...v2.25.0) (2025-12-05)


### Features

* **account:** add newcomer support card for empty state ([52bced5](https://github.com/qixing-jk/all-api-hub/commit/52bced5136f3d08510f623e77387db16eb75b341))
* **account:** hide UI elements when pin/manual sort features are disabled ([613ad53](https://github.com/qixing-jk/all-api-hub/commit/613ad53a8fe0a11d6b5b05d5a809f635860c479f))
* **account:** implement manual account reordering ([#237](https://github.com/qixing-jk/all-api-hub/issues/237)) ([08b9cc8](https://github.com/qixing-jk/all-api-hub/commit/08b9cc882263c2a153e2e01d7ac4cdf48f26fbb9))


### Bug Fixes

* **account:** allow empty tags array when updating accounts ([a4cb89f](https://github.com/qixing-jk/all-api-hub/commit/a4cb89fbe1aa07ef157ac1f549308d47eb4dc4f8))

## [2.24.0](https://github.com/qixing-jk/all-api-hub/compare/v2.23.0...v2.24.0) (2025-12-04)


### Features

* **i18n:** update app description and about page content ([283d901](https://github.com/qixing-jk/all-api-hub/commit/283d901808048d8b6f36783b9604398fa4dd6c5c))
* **i18n:** update extension name with subtitle ([54251b8](https://github.com/qixing-jk/all-api-hub/commit/54251b8ba68342a9e9f6a7a080e90093e0b7c7b1))
* **options:** add separators before specific menu items ([decb971](https://github.com/qixing-jk/all-api-hub/commit/decb971e30f93ab9a0d4b6ba6a40204fe2345da4))
* **ui:** add line-based visibility control for TagFilter ([b13a89b](https://github.com/qixing-jk/all-api-hub/commit/b13a89b3929f8b162f374cfe39e52b371fe891b0))
* **ui:** improve TagFilter overflow detection logic ([b4c638d](https://github.com/qixing-jk/all-api-hub/commit/b4c638de89ddc1370d0589092422c8b11bfbc458))
* **ui:** update app description for clarity and consistency ([bc7cfa1](https://github.com/qixing-jk/all-api-hub/commit/bc7cfa1e21e17bf4b80c946a08c00c99c9e1ebd1))
* **webdav:** expand success status codes for connectivity check ([c024197](https://github.com/qixing-jk/all-api-hub/commit/c0241973bf7ff84169ae3e9aa7585a3cbbec0d49))
* **webdav:** update WebDAV connection test messages ([1a93722](https://github.com/qixing-jk/all-api-hub/commit/1a937222d60fd25e11f2ba6a947ca1ba7faebc8d))


### Bug Fixes

* **i18n:** remove trailing periods from JSON strings ([bebc7ec](https://github.com/qixing-jk/all-api-hub/commit/bebc7ec7e63b7bdfac86539d11bd24070c550757))

## [2.23.0](https://github.com/qixing-jk/all-api-hub/compare/v2.22.0...v2.23.0) (2025-12-03)


### Features

* account tags enhance ([#228](https://github.com/qixing-jk/all-api-hub/issues/228)) ([3e267ad](https://github.com/qixing-jk/all-api-hub/commit/3e267ad450bb2b07a0721213bf56a21aa17de3f0))
* **api:** extend temp window fallback with error code matching ([2770056](https://github.com/qixing-jk/all-api-hub/commit/27700567d0f5c9d73a66a4d37643f6125f64da40))

## [2.22.0](https://github.com/qixing-jk/all-api-hub/compare/v2.21.0...v2.22.0) (2025-12-03)


### Features

* **account:** add tags support for account management ([#217](https://github.com/qixing-jk/all-api-hub/issues/217)) ([5bf7b31](https://github.com/qixing-jk/all-api-hub/commit/5bf7b31fe8844fde085b5b6dce2bb911c2dcb093))
* **content:** implement lazy loading for redemption toast UI and fix potential breaking website style ([#223](https://github.com/qixing-jk/all-api-hub/issues/223)) ([e97c7fb](https://github.com/qixing-jk/all-api-hub/commit/e97c7fbd468aa49202fde9235ca5ff8a2f46086e))
* support global channel filters and JSON edit mode ([#225](https://github.com/qixing-jk/all-api-hub/issues/225)) ([3f50cc9](https://github.com/qixing-jk/all-api-hub/commit/3f50cc902c6b5efeceef1545d238de06b8dc5d35))

## [2.21.0](https://github.com/qixing-jk/all-api-hub/compare/v2.20.0...v2.21.0) (2025-12-02)


### Features

* add CLIProxyAPI integration and settings ([#219](https://github.com/qixing-jk/all-api-hub/issues/219)) ([f8eef42](https://github.com/qixing-jk/all-api-hub/commit/f8eef4253aa657a1314efe90e7d2fb405b29eadc))


### Bug Fixes

* **auto-checkin:** remove check for already checked-in today ([16a0068](https://github.com/qixing-jk/all-api-hub/commit/16a0068fc33a8fc3aee81a0f3fc737d0d35a01c9))
* fix and simplify temporary window fetch logic ([#220](https://github.com/qixing-jk/all-api-hub/issues/220)) ([dd76112](https://github.com/qixing-jk/all-api-hub/commit/dd761125ab278464e649e98b52a807d5162d82e5))
* restore search params parsing from URL query string ([#222](https://github.com/qixing-jk/all-api-hub/issues/222)) ([3079e8e](https://github.com/qixing-jk/all-api-hub/commit/3079e8e66bd597516ba85c595443322ac4090cfb))

## [2.20.0](https://github.com/qixing-jk/all-api-hub/compare/v2.19.0...v2.20.0) (2025-12-01)


### Features

* **background:** add permissions onboarding for first-time installation ([#215](https://github.com/qixing-jk/all-api-hub/issues/215)) ([017008c](https://github.com/qixing-jk/all-api-hub/commit/017008cf25c5e8fdbdd8d972cedf8102d01f5f68))
* Gate Cookie Interceptor Headers Behind Optional Permissions for Cross-Browser Support ([#214](https://github.com/qixing-jk/all-api-hub/issues/214)) ([4d76e7d](https://github.com/qixing-jk/all-api-hub/commit/4d76e7d7476bb7e8c8ce9473e56764f438bde4bd))


### Bug Fixes

* prevent action buttons overflow in account dialog ([f0caacf](https://github.com/qixing-jk/all-api-hub/commit/f0caacfe7529fb1299724adbe423c654f44bb016))
* **redeem:** use constant for credited amount conversion factor ([c80fc6b](https://github.com/qixing-jk/all-api-hub/commit/c80fc6b2cff4cebbe1374137f07c291857275bf3))
* restrict cookie interceptor to Firefox only  ([#216](https://github.com/qixing-jk/all-api-hub/issues/216)) ([10eff3d](https://github.com/qixing-jk/all-api-hub/commit/10eff3d25c9940a63b67ac0ba03ebf1b03ff1c47))

## [2.19.0](https://github.com/qixing-jk/all-api-hub/compare/v2.18.0...v2.19.0) (2025-11-30)


### Features

* **redemption:** add loading state and toast during redemption process ([ca74037](https://github.com/qixing-jk/all-api-hub/commit/ca74037ac21b21acb0d205b9662a3a5ee2e9c109))
* **redemption:** remove clipboard read functionality ([9970933](https://github.com/qixing-jk/all-api-hub/commit/997093367c82486ff427c73dea6f9c0761663b70))


### Bug Fixes

* **i18n:** add missing background error messages ([f7e3466](https://github.com/qixing-jk/all-api-hub/commit/f7e3466a5e81094b870d13a8e7f015363e7a7e1e))
* prevent concurrent service initialization and race conditions ([12d5fe5](https://github.com/qixing-jk/all-api-hub/commit/12d5fe5d6a61de88acc4cc1d108798b759a6b5dc))
* resolve intermittent "Could not establish connection" error ([a660120](https://github.com/qixing-jk/all-api-hub/commit/a660120056054eed38c17713d306d7baf5186e76))
* **tempWindowPool:** prevent race conditions during origin pool destruction ([f595d10](https://github.com/qixing-jk/all-api-hub/commit/f595d10f263a888a2584c1dbefd656117cf20b1d))

## [2.18.0](https://github.com/qixing-jk/all-api-hub/compare/v2.17.0...v2.18.0) (2025-11-29)


### Features

* add shield settings for temporary window fallback ([#205](https://github.com/qixing-jk/all-api-hub/issues/205)) ([bf10e90](https://github.com/qixing-jk/all-api-hub/commit/bf10e90774497b6c32628f103327ee02370f1d34))
* **docs:** add redemption assist feature documentation ([d7ea3bf](https://github.com/qixing-jk/all-api-hub/commit/d7ea3bf8796a0226f208c636b2532aacab12fcf6))
* **firefox:** implement WebRequest-based cookie injection mechanism ([#201](https://github.com/qixing-jk/all-api-hub/issues/201)) ([b0edaa1](https://github.com/qixing-jk/all-api-hub/commit/b0edaa17d4b53328865110c34b9f88c96e7f5720))
* **redemption:** add theme support and remove redundant toast root check ([82f36e2](https://github.com/qixing-jk/all-api-hub/commit/82f36e28e003c9f2f475a0136cc13c910315d116))
* **redemption:** enhance prompt toast with source info & settings link ([c831ace](https://github.com/qixing-jk/all-api-hub/commit/c831ace12a9925f50a109a5d9b4d874f3f5846f7))


### Bug Fixes

* correct tailwind CSS file path in components.json ([2bac548](https://github.com/qixing-jk/all-api-hub/commit/2bac548fc3c29e4e10bec867e100a0cd045fc590))

## [2.17.0](https://github.com/qixing-jk/all-api-hub/compare/v2.16.0...v2.17.0) (2025-11-28)


### Features

* automatic pop-up prompts for one-click redemption ([#198](https://github.com/qixing-jk/all-api-hub/issues/198)) ([941a826](https://github.com/qixing-jk/all-api-hub/commit/941a8262948dfdee9929f2a94b811ef1a7e7695e))
* Unify import/export and WebDAV backup with versioned V2 schema ([#197](https://github.com/qixing-jk/all-api-hub/issues/197)) ([9ce294d](https://github.com/qixing-jk/all-api-hub/commit/9ce294da9140a25de8c1c52bb943736a85ce0b44))

## [2.16.0](https://github.com/qixing-jk/all-api-hub/compare/v2.15.0...v2.16.0) (2025-11-27)


### Features

* **account:** adjust site info layout by removing gap classes ([6e86ab6](https://github.com/qixing-jk/all-api-hub/commit/6e86ab6ad914f7991cf82de486dc70009d82a888))
* **AccountList:** add Firefox desktop warning for account creation in AccountList ([6026529](https://github.com/qixing-jk/all-api-hub/commit/6026529c2ecd5f3eec48fca9a064fb4e71ce6203))
* implement channel filtering system for API model sync ([#192](https://github.com/qixing-jk/all-api-hub/issues/192)) ([88178b1](https://github.com/qixing-jk/all-api-hub/commit/88178b15d0fe8c1589583412301f73b8472161ac))

## [2.15.0](https://github.com/qixing-jk/all-api-hub/compare/v2.14.0...v2.15.0) (2025-11-26)


### Features

* add comma-separated string parsing to MultiSelect component ([98f4f81](https://github.com/qixing-jk/all-api-hub/commit/98f4f81e7fe700213782caad860687944324e141))


### Bug Fixes

* ensure caching only occurs during full channel data sync ([2fa1309](https://github.com/qixing-jk/all-api-hub/commit/2fa1309f90b6187c1e9a0a86242187b59f3ec9ae))
* **modal:** add missing `relative` class to panel base styles ([6b46279](https://github.com/qixing-jk/all-api-hub/commit/6b4627902ee819846a6f64464ce7821bc3a55082))


### Performance Improvements

* **scheduler:** optimize upstream model caching logic ([8d666b5](https://github.com/qixing-jk/all-api-hub/commit/8d666b5914d9ebe7535972802d6811b1904cb049))

## [2.14.0](https://github.com/qixing-jk/all-api-hub/compare/v2.13.0...v2.14.0) (2025-11-24)


### Features

* **account:** remove exchange rate upper limit validation ([c0fe8e6](https://github.com/qixing-jk/all-api-hub/commit/c0fe8e6fe28847a54662fcc86e7b4b6d374e09db))
* **accountStorage:** add site metadata auto-detection during refresh ([#189](https://github.com/qixing-jk/all-api-hub/issues/189)) ([4f63faa](https://github.com/qixing-jk/all-api-hub/commit/4f63faaeb7c3ad7446e8e838d705d6dcb56d7bcf))
* **auto-checkin:** add retry and manual sign-in actions for failed attempts ([e989915](https://github.com/qixing-jk/all-api-hub/commit/e9899157580e95ee3094719a52b23cb0ee52db7b))
* **auto-checkin:** add validation for deterministic time within window ([c017b43](https://github.com/qixing-jk/all-api-hub/commit/c017b43035fad9c7106f49a334a36cbd50216744))
* **auto-checkin:** enhance auto check-in with retry strategy, skip reasons and account snapshots ([2d159ed](https://github.com/qixing-jk/all-api-hub/commit/2d159ed0e281188897cef06328cfb0311d1dd65b))
* **auto-checkin:** refactor check-in execution to concurrent processing ([ed1af45](https://github.com/qixing-jk/all-api-hub/commit/ed1af451a85eff4303e6301ab324cba3b546ddab))
* **AutoCheckin:** simplify accounts snapshot rendering logic ([763622e](https://github.com/qixing-jk/all-api-hub/commit/763622e3d141b69082cb8b6f63107dda6f2afc2a))
* **multi-select:** add copy selected values functionality ([8976227](https://github.com/qixing-jk/all-api-hub/commit/8976227afa8fab8db7669654d483ee9279bc6c46))


### Bug Fixes

* **auto-checkin:** correct default behavior for autoCheckInEnabled flag ([313d39c](https://github.com/qixing-jk/all-api-hub/commit/313d39c1552c0fd900120821d76e6f114e7f71f0))
* **auto-checkin:** correct default behavior for undefined autoCheckInEnabled ([0b77283](https://github.com/qixing-jk/all-api-hub/commit/0b77283b9e84c8196bd40fb8075be3af18c375d5))

## [2.13.0](https://github.com/qixing-jk/all-api-hub/compare/v2.12.1...v2.13.0) (2025-11-23)


### Features

* **account:** add i18n support for auth type selection ([118647c](https://github.com/qixing-jk/all-api-hub/commit/118647c1c4682f2214bcbdc254a6a91ade9ea45e))
* add new API channels management feature ([69acdc3](https://github.com/qixing-jk/all-api-hub/commit/69acdc3f73872f0bbe51337b6ac0a4d0f32d247b))
* add partial deletion failure handling for API channels ([e6dd264](https://github.com/qixing-jk/all-api-hub/commit/e6dd2644432a13bad77d546307abc3534e4fdba8))
* add warning button variant ([2a567d1](https://github.com/qixing-jk/all-api-hub/commit/2a567d1412ab572f7d69482f6d0541447a28e27c))
* **channel-mgmt:** add channel deletion support & pass channel data ([13e2755](https://github.com/qixing-jk/all-api-hub/commit/13e27552ac169c5886508a4c01e5e2a87305b87d))
* **channel:** make API key optional for edit mode ([0c5badc](https://github.com/qixing-jk/all-api-hub/commit/0c5badc8022e7cd6faf1a812764b2295a3237b6e))
* **options:** introduce reusable PageHeader component ([54d8f94](https://github.com/qixing-jk/all-api-hub/commit/54d8f947110e88d42c4e9bebc73baece063ac8c6))
* **select:** update styling for better dark mode support & consistency ([38120f1](https://github.com/qixing-jk/all-api-hub/commit/38120f148d2824960dc4ca989d0777a7f37044b8))
* **settings:** simplify data backup navigation UI ([f3140b1](https://github.com/qixing-jk/all-api-hub/commit/f3140b1133489ba55f48dc5ef133d3ef59e98df9))
* **shadcn:** support shadcn/ui component ([5badc9c](https://github.com/qixing-jk/all-api-hub/commit/5badc9c20f1418c17557d82a9c7d3f88a598fa6b))
* **sidebar:** hide new API channels when config is invalid ([ad11feb](https://github.com/qixing-jk/all-api-hub/commit/ad11feb5d7f942aa96ac3f0ddcc67336fa369e9d))
* sync conditional base URL validation ([0121ec8](https://github.com/qixing-jk/all-api-hub/commit/0121ec8c843b1ed81bec61f3a45598b752ff6c22))
* **ui:** add radix-ui components and tanstack table ([2b0cae0](https://github.com/qixing-jk/all-api-hub/commit/2b0cae031d0799ac9cc1cf88414c49e0c254e83e))
* **ui:** add table, pagination, dropdown menu, alert dialog, checkbox and popover components ([48d91fd](https://github.com/qixing-jk/all-api-hub/commit/48d91fdb77f7d940af41a018e604e972a2fea437))
* **ui:** refactor components with Radix UI primitives ([2f959df](https://github.com/qixing-jk/all-api-hub/commit/2f959dfea0e3fb255e98425aecb20007c0d50370))
* **ui:** update button variants and styling in import/export components ([26f3620](https://github.com/qixing-jk/all-api-hub/commit/26f3620ed8391b60feaa96bc0c47077c4c7dd960))


### Bug Fixes

* correct model count display and sorting in channels table ([e90e14b](https://github.com/qixing-jk/all-api-hub/commit/e90e14b371c6b9c9c5fcaa22db504dd491e49d97))
* **locales:** correct table column labels in newApiChannels.json ([309681b](https://github.com/qixing-jk/all-api-hub/commit/309681ba6c8c7c52577fbd7c4d6e9c387d64ddb6))
* **options:** apply overflow-hidden to account management container ([ffab493](https://github.com/qixing-jk/all-api-hub/commit/ffab493fb8300f72e308f73faa070e665c05e5ac))
* resolve type mismatch in status filtering logic ([386959b](https://github.com/qixing-jk/all-api-hub/commit/386959ba7c04f9598c3ef6468f1fd5d7e7ab8dd0))
* **select:** remove redundant empty select item from account selectors ([8bef7be](https://github.com/qixing-jk/all-api-hub/commit/8bef7be0e5a298c4f22b6d7f919113f784aad0de))
* **select:** remove unused "use client" directive ([8e0ae8a](https://github.com/qixing-jk/all-api-hub/commit/8e0ae8a6ad421f76c735fe39bf9dd626a3f91a3d))
* **sidebar:** correct dark mode hover styles for inactive items ([e18270f](https://github.com/qixing-jk/all-api-hub/commit/e18270fb62bd890d5542c15b8731eedd44e9f211))
* **styles:** remove duplicate dark variant definition ([fcc1d75](https://github.com/qixing-jk/all-api-hub/commit/fcc1d7517af0156d14394bc6c675d0891bec0702))

## [2.12.1](https://github.com/qixing-jk/all-api-hub/compare/v2.12.0...v2.12.1) (2025-11-22)


### Bug Fixes

* prevent unnecessary channels reload on manual tab selection ([c5e607f](https://github.com/qixing-jk/all-api-hub/commit/c5e607f762979c115f10d2ba9c353f7104c450cc))
* **sidebar:** hide new API model sync option when config is invalid ([fd646ab](https://github.com/qixing-jk/all-api-hub/commit/fd646abd9f65db44911dd862ef6eaab8f75be1c5))

## [2.12.0](https://github.com/qixing-jk/all-api-hub/compare/v2.11.0...v2.12.0) (2025-11-20)


### Features

* **MultiSelect:** enhance search with priority-based sorting ([428448f](https://github.com/qixing-jk/all-api-hub/commit/428448f8924e67e2d1b4b8085908e11e19c14389))
* **new-api-model-sync:** add model allow-list filtering capability ([#169](https://github.com/qixing-jk/all-api-hub/issues/169)) ([d60b15d](https://github.com/qixing-jk/all-api-hub/commit/d60b15d988d7bdba75fc55e69c985a091b4b9817))
* **new-api-model-sync:** implement channel upstream model options caching ([ccfb81f](https://github.com/qixing-jk/all-api-hub/commit/ccfb81f20893243ad346b8b92afb50968aa35e4b))
* **ui:** implement collapsible sidebar with animation support ([#174](https://github.com/qixing-jk/all-api-hub/issues/174)) ([fd9caea](https://github.com/qixing-jk/all-api-hub/commit/fd9caeae068e0ec09d3786629dec27b2d90e3a6a))

## [2.11.0](https://github.com/qixing-jk/all-api-hub/compare/v2.10.0...v2.11.0) (2025-11-19)


### Features

* **account-management:** enhance account management with search functionality and navigation improvements ([27ca2c4](https://github.com/qixing-jk/all-api-hub/commit/27ca2c4a32ae2058eddc38c25de3f7103d96cf0a))
* add CC Switch export functionality [#145](https://github.com/qixing-jk/all-api-hub/issues/145) ([#162](https://github.com/qixing-jk/all-api-hub/issues/162)) ([2a56026](https://github.com/qixing-jk/all-api-hub/commit/2a560265061cd2589898779a47fb56a939476c47))
* **copy-key:** add CC switch export functionality and improve token actions ([#165](https://github.com/qixing-jk/all-api-hub/issues/165)) ([975f761](https://github.com/qixing-jk/all-api-hub/commit/975f761db5d9cf1caa79ebb61aa14368f7a40cca))
* **search:** add account ID matching and account link button ([963d62b](https://github.com/qixing-jk/all-api-hub/commit/963d62bad309f8b168ecae8027f5ceadf12cf9f4))


### Bug Fixes

* **auto-checkin:** correct check-in status logic ([#166](https://github.com/qixing-jk/all-api-hub/issues/166)) ([d0887b1](https://github.com/qixing-jk/all-api-hub/commit/d0887b158992e76a03ec824a4ab4736dfde6085e))

## [2.10.0](https://github.com/qixing-jk/all-api-hub/compare/v2.9.0...v2.10.0) (2025-11-19)


### Features

* **browser:** add message retry mechanism with exponential backoff ([a04669e](https://github.com/qixing-jk/all-api-hub/commit/a04669e007472f1de562397ffa7a621e0421db02))
* **browserApi:** introduce centralized message sending with retry logic ([d8ce38c](https://github.com/qixing-jk/all-api-hub/commit/d8ce38c47350bc7f72d387ad8d06ce2809935b01))
* **model-sync:** add manual execution tab with channel selection ([#156](https://github.com/qixing-jk/all-api-hub/issues/156)) ([a94defe](https://github.com/qixing-jk/all-api-hub/commit/a94defeeab4178788a801399b36f66e2d022a579))


### Bug Fixes

* **browser-api:** replace deprecated `sendMessage` with `sendRuntimeMessage` ([9e42bdc](https://github.com/qixing-jk/all-api-hub/commit/9e42bdc38cf99c633ed0f4ebbc4479f92a024a33))
* **browserApi:** ensure minimum retry attempt count of 1 ([7edc615](https://github.com/qixing-jk/all-api-hub/commit/7edc6157a6cae0f85fc1bfd09fb34580e3326c62))
* **user-prefs:** ensure missing fields filled with defaults via deep merge ([#161](https://github.com/qixing-jk/all-api-hub/issues/161)) ([e73ce71](https://github.com/qixing-jk/all-api-hub/commit/e73ce713e40759f5bc1e7519e6bf674d2cb789bf))

## [2.9.0](https://github.com/qixing-jk/all-api-hub/compare/v2.8.1...v2.9.0) (2025-11-17)


### Features

* **api:** add support for non-JSON response types in API service ([b7b375f](https://github.com/qixing-jk/all-api-hub/commit/b7b375fcde249ec3679477b7440bcd56527bec5b))
* **api:** implement Cloudflare challenge detection and temp window fallback ([3c83583](https://github.com/qixing-jk/all-api-hub/commit/3c8358349b309858593b3e3ce792312171c0f929))
* **api:** integrate fetchApi utilities for site detection ([eeeeb0c](https://github.com/qixing-jk/all-api-hub/commit/eeeeb0c350c00f7909fffdeef21ea6daa5150b48))
* **background:** add temp window fetch handler and refactor context mgmt ([8057f4b](https://github.com/qixing-jk/all-api-hub/commit/8057f4b09f2397c4eed67987d6d13fb42c1c57ec))
* **background:** implement temp context management system ([8f2f7ab](https://github.com/qixing-jk/all-api-hub/commit/8f2f7ab0d1438c75aad938eed0ab0b138de33de8))
* **content:** add temporary window fetch handler with response parsing ([88d55c0](https://github.com/qixing-jk/all-api-hub/commit/88d55c07e57e21773fa29df4dc5012f7aba99a7d))
* **content:** ensure fetch requests include credentials ([2c4c467](https://github.com/qixing-jk/all-api-hub/commit/2c4c467df6d4cf9a5ad14cf547de19f776f3e6f5))


### Bug Fixes

* wrap window/tab creation in try-catch for proper error cleanup ([cad78e1](https://github.com/qixing-jk/all-api-hub/commit/cad78e1cb21579ff9e3169027f141fc6c50b1aa2))

## [2.8.1](https://github.com/qixing-jk/all-api-hub/compare/v2.8.0...v2.8.1) (2025-11-16)


### Bug Fixes

* **model-name:** add support for mm-dd and mm_dd date suffix patterns ([1ccb96a](https://github.com/qixing-jk/all-api-hub/commit/1ccb96a0b39b7c5c7af604e7478f58ce8d2b77be))
* **MultiSelect:** add dynamic dropdown positioning and accessibility improvements ([24d8163](https://github.com/qixing-jk/all-api-hub/commit/24d8163cc087f4c96ce8e8bc0e368e175bae75e7))

## [2.8.0](https://github.com/qixing-jk/all-api-hub/compare/v2.7.1...v2.8.0) (2025-11-16)


### Features

* **account:** implement fallback for partial account updates ([211acd5](https://github.com/qixing-jk/all-api-hub/commit/211acd5a343b86b28c37f8e9e3219666f5f6ed1a)), closes [#146](https://github.com/qixing-jk/all-api-hub/issues/146)
* allow saving account when data fetch fails during manual addition ([a618a6b](https://github.com/qixing-jk/all-api-hub/commit/a618a6b83bf86ec7e3d33c2f8bcce73505e251dc))
* **settings:** add SettingSection and per-section resets ([d567e98](https://github.com/qixing-jk/all-api-hub/commit/d567e9851e941c5eac4cdf0f9913f38c00c42746))
* **settings:** unify update/reset interfaces and introduce SettingSection for per-section reset ([4d7d37d](https://github.com/qixing-jk/all-api-hub/commit/4d7d37d20735e9cdc5b08dd69fc78fbb3b167806))

## [2.7.1](https://github.com/qixing-jk/all-api-hub/compare/v2.7.0...v2.7.1) (2025-11-11)


### Bug Fixes

* **api-sync:** ensure redirected models exist in model list ([37f64eb](https://github.com/qixing-jk/all-api-hub/commit/37f64eb5f3623f65a69b37ad6cb4dbaec705db10))

## [2.7.0](https://github.com/qixing-jk/all-api-hub/compare/v2.6.1...v2.7.0) (2025-11-10)


### Features

* **account-dialog:** dynamically update site data for new accounts ([b84371d](https://github.com/qixing-jk/all-api-hub/commit/b84371d39c2fb86877177cb4c3f92574f7f21d5e))
* **api-sync:** support async progress callbacks and inline model mapping ([178b6a8](https://github.com/qixing-jk/all-api-hub/commit/178b6a86ffc5900f54de97f47e5830fa14c3fbce))
* **model-redirect:** implement incremental model mapping merge logic ([6a184a8](https://github.com/qixing-jk/all-api-hub/commit/6a184a8a7f8dfabb7ca7459247da189cbff448dc))


### Bug Fixes

* **input:** hide password reveal button in Edge/IE ([38e56da](https://github.com/qixing-jk/all-api-hub/commit/38e56dae15ad01f4eb89e4a6fd548b36df5fef7b))

## [2.6.1](https://github.com/qixing-jk/all-api-hub/compare/v2.6.0...v2.6.1) (2025-11-09)


### ⚠ BREAKING CHANGES

* **userPreferences:** The `newApiModelSync`, `autoCheckin`, and `modelRedirect` properties are now required in user preferences.

### Features

* **autodetect:** refactor error analysis and add new error types ([eafe357](https://github.com/qixing-jk/all-api-hub/commit/eafe3574c8beed202cdbf3379280162bb67be99e))


### Bug Fixes

* **autoRefreshService:** correct type for updateSettings parameter ([c5db30e](https://github.com/qixing-jk/all-api-hub/commit/c5db30eb2865f11e743f6f9bcfd5ae644b20c860))
* **configMigration:** make migration checks more robust ([b0b7104](https://github.com/qixing-jk/all-api-hub/commit/b0b71047b450d0885d196928cec6bbd68e13c135))
* **modelMetadata:** remove redundant case-insensitive flag ([e69fc31](https://github.com/qixing-jk/all-api-hub/commit/e69fc3160d50f36fd1fcd7b58e34803b93c173a0))
* **newApiService:** handle missing newApi preference in config check ([4233c26](https://github.com/qixing-jk/all-api-hub/commit/4233c268122301cb715e4029a1bde1a298b666c0))
* prevent unnecessary WebDAV config reset during migration ([3a57174](https://github.com/qixing-jk/all-api-hub/commit/3a571747fd62c1f3a9449b20c90d057cb4f2846d))
* **sorting:** correct check-in requirement sorting logic ([805c218](https://github.com/qixing-jk/all-api-hub/commit/805c2182de0164f67df5a51438ee969b33204b88)), closes [#141](https://github.com/qixing-jk/all-api-hub/issues/141)


### Reverts

* revert incorrect part changes ([0b411ab](https://github.com/qixing-jk/all-api-hub/commit/0b411ab235515f95cb4f3cb0c8d4183945bb5c49))
* revert incorrect part changes ([6c2a022](https://github.com/qixing-jk/all-api-hub/commit/6c2a022a8dffb29ddb29faaa81c0ca9dbf2c1c04))


### Miscellaneous Chores

* release 2.6.1 ([620f932](https://github.com/qixing-jk/all-api-hub/commit/620f9325bdd9dd0b27f3cdbf2b738b66189b8852))


### Code Refactoring

* **userPreferences:** make properties non-optional ([41813c3](https://github.com/qixing-jk/all-api-hub/commit/41813c398517b27c6b7c71782108cea220f3d8b3))

## [2.6.0](https://github.com/qixing-jk/all-api-hub/compare/v2.5.0...v2.6.0) (2025-11-05)


### Features

* **channel-dialog:** improve New API channel import UI with key toggle and bulk model selection ([#122](https://github.com/qixing-jk/all-api-hub/issues/122)) ([f6aa1a7](https://github.com/qixing-jk/all-api-hub/commit/f6aa1a7f0c6f5a6b245813cfd30296df4bec005a))
* **model-redirect:** implement multi-stage normalization pipeline for model mapping ([201b1ef](https://github.com/qixing-jk/all-api-hub/commit/201b1efd07cc8c39d4f66f442de9fe61cdffc701))
* **model:** refactor model normalization and metadata service ([e70b36a](https://github.com/qixing-jk/all-api-hub/commit/e70b36a2398bd6237f8d2305c63e21ea958ab75e))
* **options:** dynamically load models for redirection ([f50f552](https://github.com/qixing-jk/all-api-hub/commit/f50f55281ae910874911f0f53265e54c3f619325))
* **refactor:** remove unused model name normalization utilities ([f9f88fb](https://github.com/qixing-jk/all-api-hub/commit/f9f88fb7ef8350a0226f05e97499969380151ed2))


### Bug Fixes

* **model normalization:** align with Veloera backend and preserve hyphens ([44775b7](https://github.com/qixing-jk/all-api-hub/commit/44775b733f260d8ee4ac88365d6fb05a2a73ab3a))
* **model-metadata:** Avoid browser storage quota, improve matching ([54aa24c](https://github.com/qixing-jk/all-api-hub/commit/54aa24c32739d911227ce4a8300c6fcc5a951719))
* **model-normalization:** align rename logic and tests to Go metadata rules ([ce86f55](https://github.com/qixing-jk/all-api-hub/commit/ce86f5596fe5349ec3b8734048d2997a1c1de2e2))
* **model-normalization:** rewrite normalization logic for Go-compat ([3855d42](https://github.com/qixing-jk/all-api-hub/commit/3855d42b3f723907b759a0fef4a8cdfce26ab13f))
* **options:** refetch model list on preference change ([6fb7760](https://github.com/qixing-jk/all-api-hub/commit/6fb7760a51e09f19cbc3576d1d416679cca6b36b))
* prevent stale field overwrite in PUT requests ([6661239](https://github.com/qixing-jk/all-api-hub/commit/66612396d2cff16259b52fd3c6743f7f5a5b7fad))
* **types:** correct `CreateChannelPayload` channel type to exclude `id` ([2342f38](https://github.com/qixing-jk/all-api-hub/commit/2342f38278c9c4456de6fcaf2c944355b149d438))
* unify and extend date suffix removal for flexible model name normalization ([1538c4e](https://github.com/qixing-jk/all-api-hub/commit/1538c4ee5d4a3796fd2d12c2029f1eafecbf3d4e))

## [2.5.0](https://github.com/qixing-jk/all-api-hub/compare/v2.4.1...v2.5.0) (2025-11-03)


### Features

* **account:** add autoFocus to AccountSearchInput component ([72f3065](https://github.com/qixing-jk/all-api-hub/commit/72f30655022e49bb97852cfea7ee114997e58ed7))
* **api:** add support for neo-api site type ([295a426](https://github.com/qixing-jk/all-api-hub/commit/295a426266d545cbb7b7f8773a2f24c020c1eddc))


### Bug Fixes

* correct Base64 encoding for CherryStudio URL generation ([c065a87](https://github.com/qixing-jk/all-api-hub/commit/c065a873a35582fed7e38a81b4e6bac43a5a7a1d)), closes [#118](https://github.com/qixing-jk/all-api-hub/issues/118)
* ensure account token exists before channel creation dialog ([1c81c97](https://github.com/qixing-jk/all-api-hub/commit/1c81c9792883940a298a1c7a1b1c96c8a42f7c75))
* **newApiService:** only fetch model names instead of full model data ([e349be9](https://github.com/qixing-jk/all-api-hub/commit/e349be924e9107adee8d7f3ca164ce1e1fe466f6))
* remove redundant account fetching and token validation in channel dialog ([939b1c4](https://github.com/qixing-jk/all-api-hub/commit/939b1c4411ba0bd4a71be18dc333a97e701e9bfb)), closes [#119](https://github.com/qixing-jk/all-api-hub/issues/119)

## [2.4.1](https://github.com/qixing-jk/all-api-hub/compare/v2.4.0...v2.4.1) (2025-11-01)


### Bug Fixes

* **options:** ensure options page opens in new tab ([04ac041](https://github.com/qixing-jk/all-api-hub/commit/04ac04145ebb25c04f17b3c83b9e42d3f95b0c5e))

## [2.4.0](https://github.com/qixing-jk/all-api-hub/compare/v2.3.0...v2.4.0) (2025-11-01)


### Features

* **account:** integrate New API channel dialog into auto-import ([f5530d5](https://github.com/qixing-jk/all-api-hub/commit/f5530d56ed3baa9ad57cc8eda69ce3d36d6d8464))
* **api:** add basic RIX_API support ([0f67e77](https://github.com/qixing-jk/all-api-hub/commit/0f67e7768e769a65832a8c0c6bbf5ebcf1357c85))
* **channel-management:** unify New API channel creation defaults & introduce dialog UI ([77c0f43](https://github.com/qixing-jk/all-api-hub/commit/77c0f4303196fa1868646424f86113fae406e3dd))
* **MultiSelect:** support collapsible selected section & improve input UX ([f38aca8](https://github.com/qixing-jk/all-api-hub/commit/f38aca8e85b70d74e47aa2594ff07edf60c03805))
* **site-detection:** enhance type detection with user ID fallback ([4d35b75](https://github.com/qixing-jk/all-api-hub/commit/4d35b7560b99c87fbe95c923bb69ee5e72ed2f9f))
* **toaster:** add dismiss button to non-loading toast notifications ([c095aa1](https://github.com/qixing-jk/all-api-hub/commit/c095aa15c39f3c269b59eb32cb8b27b32636774d))


### Bug Fixes

* **account:** resolve auto-config errors and token handling ([bf73c34](https://github.com/qixing-jk/all-api-hub/commit/bf73c34f515d6a6871efa1db9462fc262d7013c0))
* **api:** improve retry mechanism with user feedback ([957424e](https://github.com/qixing-jk/all-api-hub/commit/957424ead6509be745387b307e41a5984c0ae59a))
* **api:** remove redundant type and fix response handling ([4448b1e](https://github.com/qixing-jk/all-api-hub/commit/4448b1ec3449b4c8d6947edf29d85d8e6815a17d))
* **api:** restore original logic in fetchApi and _fetchApi functions ([7048aef](https://github.com/qixing-jk/all-api-hub/commit/7048aefbfd3240d1c060abf9e6afb6bc48393fc9))
* **channel:** add update functionality and improve type safety ([e29b2ff](https://github.com/qixing-jk/all-api-hub/commit/e29b2ff9e94700f34c5f27a8a1906f1da91a946b))
* **channel:** remove redundant fallback model suggestions ([4d0f5a7](https://github.com/qixing-jk/all-api-hub/commit/4d0f5a7b5500b1f66e0f0587bc358b976ea08501))
* **channel:** reorganize imports and clean up unused types ([996ccb8](https://github.com/qixing-jk/all-api-hub/commit/996ccb805a0c87ed547046fadafa7c6352e222da))
* correct translation keys and improve code formatting ([d26e770](https://github.com/qixing-jk/all-api-hub/commit/d26e7705d5b5d66bdea661c0b01c919de2dccb50))
* **eslint:** move global configs after ignores and spread TS recommended ([e6bf040](https://github.com/qixing-jk/all-api-hub/commit/e6bf040c78802a5defa01fed5b42e09b9b699a68))
* handle unknown channel type with explicit fallback value ([8dda18c](https://github.com/qixing-jk/all-api-hub/commit/8dda18cfcf6e728e8cf2a017a4f47abefb3807ce))
* **MultiSelect:** optimize performance with large selections ([6e26250](https://github.com/qixing-jk/all-api-hub/commit/6e262507c1f5bb82b59f28d01b877825388bc327))
* **MultiSelect:** use official `immediate` prop to open combobox on focus ([58a4359](https://github.com/qixing-jk/all-api-hub/commit/58a43595e1c94461bacded897fc47b590d051660))
* **newApi:** ensure group string format compatibility with API ([5a5d6c8](https://github.com/qixing-jk/all-api-hub/commit/5a5d6c8a205f54db9842f2c86be1a1ff9977d475))
* **newApiService:** prevent nested object mutation in channel creation ([fae0d19](https://github.com/qixing-jk/all-api-hub/commit/fae0d19af9862bc9cb79335030422db916824dd6))
* **newApiService:** wrap model fetches in try-catch to handle errors gracefully ([27e18d4](https://github.com/qixing-jk/all-api-hub/commit/27e18d41671798f7ea5c202a049e6d1dc3b0bf6c))
* **newapi:** unify and enhance detected account import as channels ([58338d4](https://github.com/qixing-jk/all-api-hub/commit/58338d42ec983cdf3e7ad6b22b568fdde5cac900))
* prevent stale callback in ChannelDialog success handler ([9c89ce1](https://github.com/qixing-jk/all-api-hub/commit/9c89ce1568c463914843ecef6b30321025902651))
* remove channel defaults config and update imports ([4cd6850](https://github.com/qixing-jk/all-api-hub/commit/4cd6850f0d734f82e454b3f11569b721c5fc0fdc))
* remove meaningless disabled check in virtual config ([c8472a4](https://github.com/qixing-jk/all-api-hub/commit/c8472a4cd17d5ae87661e68c506306b30e6f6fc3))
* replace `fetchUserGroups` with `fetchSiteUserGroups` ([cb540a0](https://github.com/qixing-jk/all-api-hub/commit/cb540a0f839d7e146bed81c5ba590303bc015b98))
* **siteType:** ensure default config merged with site-specific overrides ([2e808f7](https://github.com/qixing-jk/all-api-hub/commit/2e808f78fd7b42075c463c094cc44c3a54e1b4bb))
* **toast:** prevent empty message display in toast notifications ([0cb3617](https://github.com/qixing-jk/all-api-hub/commit/0cb36176cb7eabb0a007e66614158ba2df879bf6))


### Performance Improvements

* **multi-select:** improve rendering performance with virtual scrolling ([1ab1a5f](https://github.com/qixing-jk/all-api-hub/commit/1ab1a5fc4fe3d910ef2851de6976b67b2f20835d))

## [2.3.0](https://github.com/qixing-jk/all-api-hub/compare/v2.2.1...v2.3.0) (2025-10-31)


### Features

* **account-pinning:** implement account pin/unpin and top-priority sorting ([e651b79](https://github.com/qixing-jk/all-api-hub/commit/e651b797d1f03b41075519a59eb50ae16613e07d))
* **account:** adjust SiteInfo layout and pin button visibility ([5e9303f](https://github.com/qixing-jk/all-api-hub/commit/5e9303fe35722d0190cb18a84cb5c5ad33238694))
* **account:** align site info components and icons ([88f8224](https://github.com/qixing-jk/all-api-hub/commit/88f8224c03694b7889dbd30009c4d821d02dd67c))
* convert Tooltip wrapper from span to div for flex alignment ([38c4f66](https://github.com/qixing-jk/all-api-hub/commit/38c4f6679d628d72ea50e306da285c9a94e98565))
* **eslint:** add Node.js globals configuration ([1e231ba](https://github.com/qixing-jk/all-api-hub/commit/1e231babcc9978b4f668f241a801a7627f39c554))
* **eslint:** integrate prettier config to avoid style conflicts ([08a484e](https://github.com/qixing-jk/all-api-hub/commit/08a484e16378aa1c28a61ea750f093c29a6d5b5c))


### Bug Fixes

* **account-list, migration:** shrink pin icon and fix config migration version ([d1270d8](https://github.com/qixing-jk/all-api-hub/commit/d1270d8747f0f212d6e64d18f65e712cf07ad35c))
* add missing braces to switch cases for eslint compliance ([dd0fcbf](https://github.com/qixing-jk/all-api-hub/commit/dd0fcbf7024ac14cfcbf015c46ea786dbe0a52b4))
* **apiService:** correct parameter name and usage in fetchApi ([d0f0805](https://github.com/qixing-jk/all-api-hub/commit/d0f0805ca636d923428d6ad0ddd3e63cfc4d6331))
* **config-migration:** ensure new criteria default to disabled ([daaf8eb](https://github.com/qixing-jk/all-api-hub/commit/daaf8eb85a8363e35f3d44a77cce550095e2c3ac))
* **sorting:** prioritize current site criteria in sorting config ([e063863](https://github.com/qixing-jk/all-api-hub/commit/e0638637e4131ab92a5b9d98fd5705766c4075ca))
* **ui:** style and placement of pin indicator in account list ([338ba1c](https://github.com/qixing-jk/all-api-hub/commit/338ba1c0c0976d379a34bbee6e971f2b441088fb))

## [2.2.1](https://github.com/qixing-jk/all-api-hub/compare/v2.2.0...v2.2.1) (2025-10-31)


### Bug Fixes

* **account-dialog:** remove isDetected check for auto-config button ([8d0a248](https://github.com/qixing-jk/all-api-hub/commit/8d0a248ebdabf7f0c55e956d2308d30b6ba9ec7b))
* **account:** ensure account detection refreshes with display data changes ([c94f71b](https://github.com/qixing-jk/all-api-hub/commit/c94f71b9108318c8d67eadfd954a5ad2674fe088))
* **account:** remove accessToken requirement for cookie auth type ([20af9c5](https://github.com/qixing-jk/all-api-hub/commit/20af9c5e68f7ab0794535b00ac661f5fe6e9923a))

## [2.2.0](https://github.com/qixing-jk/all-api-hub/compare/v2.1.0...v2.2.0) (2025-10-30)


### Features

* add auto check-in result/history UI, adjust default and ux ([c7494d9](https://github.com/qixing-jk/all-api-hub/commit/c7494d9d9c41f85ac49662cd7ce36ad0791a07bf))
* add document assistant tools for automated translation and maintenance ([f5ee7d1](https://github.com/qixing-jk/all-api-hub/commit/f5ee7d1f381ec5fbfd9943a27248fb70c9ec59a4))
* **auto-checkin:** implement daily site auto check-in with time window and status UI ([233ba0d](https://github.com/qixing-jk/all-api-hub/commit/233ba0dc56e26639f36ceb00d6a68a434622b422))
* **ci:** add auto-translate documentation GitHub Actions workflow ([f3574de](https://github.com/qixing-jk/all-api-hub/commit/f3574deca4dabaa8d8a876ee6399e6e5456d8fca))
* **i18n:** add Japanese language support to docs ([f8811c5](https://github.com/qixing-jk/all-api-hub/commit/f8811c595023daa060c6948f865f6d82b6724bdc))
* **options:** refactor options basic settings page to use fixed tabs and mobile overflow menu ([17b08fc](https://github.com/qixing-jk/all-api-hub/commit/17b08fc62ec183932b72490c8ac9eb5722f1bb1a))
* **sidebar:** add conditional rendering for autoCheckin menu item ([7261d02](https://github.com/qixing-jk/all-api-hub/commit/7261d0285d8f093fb401987057ee45ae4d96131c))


### Bug Fixes

* **auto-checkin:** handle case sensitivity in check-in status detection ([3ca324a](https://github.com/qixing-jk/all-api-hub/commit/3ca324aa6e1f649ec845059e36f3916139f7a93a))
* **auto-checkin:** handle edge cases for time window calculation ([e760a28](https://github.com/qixing-jk/all-api-hub/commit/e760a28fc6c725b3276370df42c9b036db08a320))
* **basic-settings:** ensure accurate mobile tab overflow menu ([35a826a](https://github.com/qixing-jk/all-api-hub/commit/35a826a833a6129b7cc1642fcfa6f62fa034c349))
* **BasicSettings:** remove redundant provider wrapper and unused import ([fd0f93d](https://github.com/qixing-jk/all-api-hub/commit/fd0f93d36625b49ca22aeab7507a6db5ca1ab2df))
* **locales:** add missing 'autoCheckin' translation for en and zh_CN UI ([d4cf957](https://github.com/qixing-jk/all-api-hub/commit/d4cf957c9c3414561ab18843599ad3eb7a58396a))
* **options:** improve tabs overflow menu and language icon ([2eab863](https://github.com/qixing-jk/all-api-hub/commit/2eab863410d580c05c8f9862ef1ebbb823df6813))
* Remove redundant clearTimeout call. ([ac0a3d4](https://github.com/qixing-jk/all-api-hub/commit/ac0a3d425bf9a878ca258e74398086a26e1c3f18))
* **StatusCard:** handle invalid date strings in status display ([d514979](https://github.com/qixing-jk/all-api-hub/commit/d514979443b1300622b62702e3fef0399f3f25be))
* **StatusCard:** wrap content in CardContent for proper component structure ([8ebe279](https://github.com/qixing-jk/all-api-hub/commit/8ebe279ed87c1eb711096df336b89aeb55ddc3e0))
* **translate:** correct docs directory path to point to nested docs folder ([14a2d26](https://github.com/qixing-jk/all-api-hub/commit/14a2d264080214051dcaebbe78efa0c03d7ab5aa))

## [2.1.0](https://github.com/qixing-jk/all-api-hub/compare/v2.0.0...v2.1.0) (2025-10-29)


### Features

* **account:** add username search and highlighting support ([c084b33](https://github.com/qixing-jk/all-api-hub/commit/c084b33110ee84aa92b1128b509229c93606bffe))


### Bug Fixes

* **empty-results:** add config validation warning for missing API settings ([e4237a5](https://github.com/qixing-jk/all-api-hub/commit/e4237a56e9defd0d667c400cc93d96841f8e04bf))
* enable i18n support for background service ([3abf0e0](https://github.com/qixing-jk/all-api-hub/commit/3abf0e0cb4238774bc864563401e4a2bb6aeca3c))
* **new-api:** add config validation helper and i18n error messages ([6faa545](https://github.com/qixing-jk/all-api-hub/commit/6faa545754f1a4f0b576f2c573d938742197dd08))

## [2.0.0](https://github.com/qixing-jk/all-api-hub/compare/v1.38.0...v2.0.0) (2025-10-29)


### Features

* **assets:** migrate to @wxt-dev/auto-icons for centralized icon handling ([4ba680a](https://github.com/qixing-jk/all-api-hub/commit/4ba680a8f5042e0c224a1264b8cfe4412d6d768f))
* **background:** refactor service initialization logic ([64bc88e](https://github.com/qixing-jk/all-api-hub/commit/64bc88edb07dbc494ba6e24b49b3b45e97dd1387))
* **devops:** add Husky git hooks for lint, format, test, and type check workflows ([#89](https://github.com/qixing-jk/all-api-hub/issues/89)) ([fbedd5c](https://github.com/qixing-jk/all-api-hub/commit/fbedd5ccb0550dae29ee255827daf8afe58a8325))
* **i18n:** remove duplicate 'saveFailed' translation key ([956988e](https://github.com/qixing-jk/all-api-hub/commit/956988e8f5fb34319ecb35f418e55ce43c46fa50))
* **new-api-model-sync:** enhance filter bar with execution statistics ([d564f97](https://github.com/qixing-jk/all-api-hub/commit/d564f9754ef10f8a6af6e68c7bce0785be5281ea))
* **newApiModelSync:** per-row sync action button on results table ([594ae34](https://github.com/qixing-jk/all-api-hub/commit/594ae34da9a8cbd63b9d424cf4be86e55fb0b583))
* **options/newApiModelSync:** implement New API模型同步 initial service, background, and settings UI ([fef6091](https://github.com/qixing-jk/all-api-hub/commit/fef609148783daa8ad452a24605b5abd1b546c73))
* **options:** implement execution & results UI for New API model sync ([557f823](https://github.com/qixing-jk/all-api-hub/commit/557f8233db69e9c94edf4fd2dca9cc79f63e896d))
* **ui:** update application logo ([45019f8](https://github.com/qixing-jk/all-api-hub/commit/45019f8baa5245b4aaf0eb72c62caa49243c93c3))


### Bug Fixes

* correct navigation URL by removing redundant slash ([a91ae4f](https://github.com/qixing-jk/all-api-hub/commit/a91ae4f95a14a166ab12c8f903d579c9681c90f4))
* **FilterBar:** replace padding class with magnifying glass icon ([dd8e294](https://github.com/qixing-jk/all-api-hub/commit/dd8e2940418973c4a9b7be9415cb1378a1ab50dd))
* handle undefined `finishedAt` in ResultsTable timestamp display ([0a7fc86](https://github.com/qixing-jk/all-api-hub/commit/0a7fc8613c5428986232dd7ef70fb0fa16533530))
* **locales:** add missing 'newApiModelSync' translation key ([ab35b0e](https://github.com/qixing-jk/all-api-hub/commit/ab35b0eef4b03d55773a60f2848759d55dd4cf1d))
* **new-api-model-sync:** row retry only updates target & progress UI ([a12742d](https://github.com/qixing-jk/all-api-hub/commit/a12742d7f1e0dc9f4df7591bdde420def38d2a31))
* **new-api-model-sync:** update channel list response handling and types ([c7b0fc8](https://github.com/qixing-jk/all-api-hub/commit/c7b0fc871398cc3572f3db03527f92958e31fa00))
* **NewApiModelSync:** add search icon to input field ([da838f0](https://github.com/qixing-jk/all-api-hub/commit/da838f07748c8a8f75dd4800fc4ab0800f068ea6))
* **rate-limiter:** add input validation and prevent zero intervals ([822513a](https://github.com/qixing-jk/all-api-hub/commit/822513ae729a1d2c39d34c7ad45f8b63434d5026))
* **scheduler:** ensure progress cleanup on batch sync errors ([fbaa2b8](https://github.com/qixing-jk/all-api-hub/commit/fbaa2b87561f97918eac2512e3b4a4103746d99d))
* **ui:** adjust ProgressCard layout spacing and alignment ([1a66a4c](https://github.com/qixing-jk/all-api-hub/commit/1a66a4c36dd7379a698d5b0cc27a0e0c94ed0935))


### Performance Improvements

* **pre-commit:** improve auto-fix workflow and error handling ([74a6a91](https://github.com/qixing-jk/all-api-hub/commit/74a6a9189da5c6d81665d9707000965df26c1e38))
* **pre-commit:** optimize checks with lint-staged integration ([3f586c3](https://github.com/qixing-jk/all-api-hub/commit/3f586c3c73c095b29f8a4fc09aa96fac12a9c0be))


### Miscellaneous Chores

* release 2.0.0 ([6d2de2e](https://github.com/qixing-jk/all-api-hub/commit/6d2de2e073b14c9e1d12521e87a1a17ff02cdbd5))

## [1.38.0](https://github.com/qixing-jk/all-api-hub/compare/v1.37.0...v1.38.0) (2025-10-27)


### Features

* **account-sorting:** pin accounts with custom check-in or redeem URLs to top ([#80](https://github.com/qixing-jk/all-api-hub/issues/80)) ([2207440](https://github.com/qixing-jk/all-api-hub/commit/22074409c955d139e7a9f6076864ccd14ae981b1))
* **account:** add total count display in account list header ([5ee0822](https://github.com/qixing-jk/all-api-hub/commit/5ee082218b78bb62e1bd066cf07af7ec88d68e35))
* **account:** disable sort buttons and always show header during search ([5f0ac59](https://github.com/qixing-jk/all-api-hub/commit/5f0ac59bb9fc27d2a61825362fe4a0e575e7e37b))
* **sort:** add custom redeem and open tab match as sort rules ([8fe2951](https://github.com/qixing-jk/all-api-hub/commit/8fe2951aaa491babf40a6048232527863e084899))
* **testing:** add Vitest, MSW, browser API mock, and CI for extension apps ([721c5cf](https://github.com/qixing-jk/all-api-hub/commit/721c5cfc51d05cfe882f4d2302fb484516ca1a7e))


### Bug Fixes

* **account:** correct tab matching logic and add score parameter ([c40f8a3](https://github.com/qixing-jk/all-api-hub/commit/c40f8a348e2220bc3087f66746c5753fe1c9bc6e))
* **config:** correct sorting config migration logic strictness ([8df55de](https://github.com/qixing-jk/all-api-hub/commit/8df55de18ca5f675dba6182254ff9b80d524c674))
* **config:** ensure deep copy of default sorting criteria ([6d7da69](https://github.com/qixing-jk/all-api-hub/commit/6d7da69ccb26b7b3ae9e9d2cd32bde582d7d0399))
* **config:** resolve path alias using `rootDir` in vitest config ([72e444b](https://github.com/qixing-jk/all-api-hub/commit/72e444b05a3c330c546f340f4d3c36b65b9919e2))
* **sorting:** migrate and default new criteria to disabled ([24632ae](https://github.com/qixing-jk/all-api-hub/commit/24632aec12381347af6b5b7b8984dd44a78e5c3c))
* **sorting:** remove obsolete version field from config interfaces ([4171abc](https://github.com/qixing-jk/all-api-hub/commit/4171abc5cd3c61d20436ecd00ec1c13cd3eb2b84))
* **sorting:** remove redundant click handler for toggle switch ([ea6fdd3](https://github.com/qixing-jk/all-api-hub/commit/ea6fdd3c8a57f437c0a536ea2ad5a988e84c76aa))
* use migratedPrefs in migration loop condition ([04c0c4a](https://github.com/qixing-jk/all-api-hub/commit/04c0c4a4347f4215658c28d4166b536acaee19fe))

## [1.37.0](https://github.com/qixing-jk/all-api-hub/compare/v1.36.0...v1.37.0) (2025-10-27)


### Features

* **account-search:** implement composite multi-field account search across UI surfaces ([603a04d](https://github.com/qixing-jk/all-api-hub/commit/603a04dd6e788d4fdf9200c5169977497aea4a68))
* **account:** adjust search input size to small for better UI fit ([c944a64](https://github.com/qixing-jk/all-api-hub/commit/c944a64845fdd4c66e016d87b34e7be828fe7134))
* add side panel open functionality ([ad90a8a](https://github.com/qixing-jk/all-api-hub/commit/ad90a8a467625cc7502d9fd1aac28c299a52f079))
* **ui:** adjust balance tab currency display font size in compact mode ([47a13f9](https://github.com/qixing-jk/all-api-hub/commit/47a13f94f0a28e25ffd15a2d0aeb4232df13f7d0))
* **ui:** restructure balance section layout and spacing ([af5df7b](https://github.com/qixing-jk/all-api-hub/commit/af5df7b061ab25875043d37ae3fa270077e99253))
* **ui:** simplify BalanceTabs layout by removing redundant wrapper div ([85863f3](https://github.com/qixing-jk/all-api-hub/commit/85863f399244fb98dd7e447df7056d0529239ba5))
* **ui:** update action buttons size from sm to default ([cba5edc](https://github.com/qixing-jk/all-api-hub/commit/cba5edcbab3553186aa36170eef9ed7972592e27))


### Bug Fixes

* **account:** prevent default and stop propagation on Escape key press ([d7b5668](https://github.com/qixing-jk/all-api-hub/commit/d7b56685e96701f82710c1f8cbd2f09dda2ea9cd))
* **i18n:** add 'clear' action translation and update usage ([122be7c](https://github.com/qixing-jk/all-api-hub/commit/122be7c510233eb03be3509b838334731c035c13))

## [1.36.0](https://github.com/qixing-jk/all-api-hub/compare/v1.35.0...v1.36.0) (2025-10-26)


### Features

* **account:** add configurable redeem page path and navigation action ([7a78e1a](https://github.com/qixing-jk/all-api-hub/commit/7a78e1af598f24f3380fd2e8035f92142dd35b98))
* **check-in:** allow disabling auto-open redeem ([#78](https://github.com/qixing-jk/all-api-hub/issues/78)) ([a4cc3f4](https://github.com/qixing-jk/all-api-hub/commit/a4cc3f4314d860a5466e7e1927d0c4e1b19d1f9f))
* **navigation:** support opening both check-in and redeem pages simultaneously ([b5242af](https://github.com/qixing-jk/all-api-hub/commit/b5242af5808931cab159da7a47f442c0a9d91730))


### Bug Fixes

* correct site URL input icon alignment ([1234a35](https://github.com/qixing-jk/all-api-hub/commit/1234a351830c51f0a36459ce3c58fe2a0f2050ed))
* **siteType:** update API router paths for various sites ([4c54093](https://github.com/qixing-jk/all-api-hub/commit/4c540937c00458d4e07fba2aa4504af3c94c1d1f))

## [1.35.0](https://github.com/qixing-jk/all-api-hub/compare/v1.34.0...v1.35.0) (2025-10-26)


### Features

* **account:** replace check-in icons with CurrencyYenIcon ([475b0a2](https://github.com/qixing-jk/all-api-hub/commit/475b0a21f476439744769c96411b98de912390f2)), closes [#68](https://github.com/qixing-jk/all-api-hub/issues/68)


### Bug Fixes

* **check-in:** auto-reset custom check-in accounts daily ([6382ff4](https://github.com/qixing-jk/all-api-hub/commit/6382ff44fb3afb3a0eb7e4afa396bfaddeba5fae))
* **check-in:** correct default value for `isCheckedInToday` flag ([90359f6](https://github.com/qixing-jk/all-api-hub/commit/90359f683063d01ac0d973b7cecbbc47bd8fdaf0))
* correct default `isCheckedInToday` value in documentation ([1b70a65](https://github.com/qixing-jk/all-api-hub/commit/1b70a65b2b93ca7255dc3eeb2971f71f5eb6ce67))
* **i18n:** add 'more' action translation ([c47807f](https://github.com/qixing-jk/all-api-hub/commit/c47807fdcfa5d9fa59cc1d2587e6bf86cc73b811))

## [1.34.0](https://github.com/qixing-jk/all-api-hub/compare/v1.33.0...v1.34.0) (2025-10-26)


### Features

* **webdav:** add automatic WebDAV account data sync with merge strategy ([b03df00](https://github.com/qixing-jk/all-api-hub/commit/b03df00a094312a8629670ff41c76634f67ff73a))


### Bug Fixes

* correct WebDAV auto-sync button text and add missing locale keys ([ebc487c](https://github.com/qixing-jk/all-api-hub/commit/ebc487c10c81a4307e223fc26cdd40c350a81b61))
* replace chrome.runtime with browser.runtime and improve error handling ([f122d0a](https://github.com/qixing-jk/all-api-hub/commit/f122d0a94794a5cdb6eb30f896fa53aa41e61386))

## [1.33.0](https://github.com/qixing-jk/all-api-hub/compare/v1.32.1...v1.33.0) (2025-10-25)


### Features

* **layout:** introduce reusable AppLayout component ([d12b83c](https://github.com/qixing-jk/all-api-hub/commit/d12b83c0de094c4e691dc1e32481ba7690eaee4e))

## [1.32.1](https://github.com/qixing-jk/all-api-hub/compare/v1.32.0...v1.32.1) (2025-10-25)


### Bug Fixes

* **card:** correct right content container width on small screens ([641bf07](https://github.com/qixing-jk/all-api-hub/commit/641bf07556b1de1f204bf459ee90637d37d5a4d4))

## [1.32.0](https://github.com/qixing-jk/all-api-hub/compare/v1.31.0...v1.32.0) (2025-10-25)


### Features

* **account:** improve UI layout and responsiveness ([6b3868a](https://github.com/qixing-jk/all-api-hub/commit/6b3868ad08856446bc6149052565c20783b76053))
* **config:** extract React DevTools auto-injection into dedicated plugin ([2b243b2](https://github.com/qixing-jk/all-api-hub/commit/2b243b27e8563122aa050d8bd4c48686de4632bf))
* **plugins:** add configurable react-devtools auto plugin with cache ([3264c1c](https://github.com/qixing-jk/all-api-hub/commit/3264c1c0e75a00ba5edc6d155f42e5b617a53e27))
* **react-devtools:** enhance plugin with env vars and force fetch support ([95b2126](https://github.com/qixing-jk/all-api-hub/commit/95b21264e607abb95640e153b4b06fdd0672bafa))
* **ui:** improve CardItem responsive layout ([8f2baee](https://github.com/qixing-jk/all-api-hub/commit/8f2baee12f661260ea7544e26fa46825abfba87d))


### Bug Fixes

* remove redundant width classes from input fields ([9be8a8c](https://github.com/qixing-jk/all-api-hub/commit/9be8a8cfc86dff0c3cbf9b4c6f300599d013e0cc))
* **sidebar:** correct mobile overlay z-index to ensure proper layering ([bc57532](https://github.com/qixing-jk/all-api-hub/commit/bc57532f8b3391e3eb570d4c42cef396bd2a9347))
* **ui:** adjust button sizes with responsive scaling for mobile ([817c501](https://github.com/qixing-jk/all-api-hub/commit/817c501093e364f1161c77cf28c71cb4e9e52269))
* **ui:** correct z-index stacking order in Sidebar component ([77938db](https://github.com/qixing-jk/all-api-hub/commit/77938dbc5c48699dddc5fe524896c2045dc92259))
* **ui:** ensure consistent CardContent usage across components ([d0e8d25](https://github.com/qixing-jk/all-api-hub/commit/d0e8d25a2c548c31c504e01b2f63681f8fc67b11))
* **ui:** implement responsive sizing for buttons, cards and icons ([eb6d10e](https://github.com/qixing-jk/all-api-hub/commit/eb6d10e9a8d0fd5ce108a09d2699758d1eb24789))
* **ui:** refactor password input fields to use `rightIcon` prop ([5d2d1ad](https://github.com/qixing-jk/all-api-hub/commit/5d2d1ad4b8f6eedce448d97e7eb6efdb62ed3b5a))
* **ui:** wrap card content in CardContent component for consistency ([f23e1f7](https://github.com/qixing-jk/all-api-hub/commit/f23e1f7244e596f4b12e2d1b20dad1872069616a))

## [1.31.0](https://github.com/qixing-jk/all-api-hub/compare/v1.30.0...v1.31.0) (2025-10-24)


### Features

* **account:** add account creation button and restructure layout ([c433b7d](https://github.com/qixing-jk/all-api-hub/commit/c433b7d377b63f3a0d7f9c8ca424444366469534)), closes [#60](https://github.com/qixing-jk/all-api-hub/issues/60)
* **account:** add siteName support to account detection flow ([ffa2b8a](https://github.com/qixing-jk/all-api-hub/commit/ffa2b8aababcb579eaa898817b659130a694afed))
* **account:** add usage log feature to account management ([8bd878b](https://github.com/qixing-jk/all-api-hub/commit/8bd878b1c265ebd940e71500ec2f55e47a7be5d9))
* **account:** adjust balance display width to improve responsiveness ([beaff87](https://github.com/qixing-jk/all-api-hub/commit/beaff873cb7c9e353bbd12b72477fd57e04f3aa3))
* add missing i18n translation dependencies to useEffect hooks ([fd71410](https://github.com/qixing-jk/all-api-hub/commit/fd71410f308d51062fd6312aafafa0fd5e8a8c11))
* **api:** enhance user info handling with fallback mechanism ([30b5cd0](https://github.com/qixing-jk/all-api-hub/commit/30b5cd0762b9e906b03a3b660d408c6f1c50a5dc))
* **SortingPrioritySettings:** auto-save on drag end & remove save button ([8847cc2](https://github.com/qixing-jk/all-api-hub/commit/8847cc2c969824e6a890f4e0ccb904ff34ed51ce))
* **ui:** streamline ImportExport layout with consistent spacing ([4040ca2](https://github.com/qixing-jk/all-api-hub/commit/4040ca211e73cda2ebf57fd381175acc29fa8ba9))


### Bug Fixes

* **account:** update SiteInfo IconButton sizes and aria-labels ([89ae2c9](https://github.com/qixing-jk/all-api-hub/commit/89ae2c93ad4a710680cbb1d6679f1cd59e9f3b74))
* **card:** correct padding props and password toggle button styling ([57b8c3b](https://github.com/qixing-jk/all-api-hub/commit/57b8c3b6ec646297680f49e7de790aa33d79310e))
* **import:** adjust card content padding to 'md' for better spacing ([105fadf](https://github.com/qixing-jk/all-api-hub/commit/105fadf655ce264e0a4678f4ea3132e69b846acd))
* **import:** adjust import section UI spacing and textarea height ([11bd49a](https://github.com/qixing-jk/all-api-hub/commit/11bd49ad6739d43648c347423dd642c704385efd))
* **locales:** add missing translations for visibility toggle and descriptions ([a2a10b6](https://github.com/qixing-jk/all-api-hub/commit/a2a10b681c1094929f3ba351307dc855cd46ec5d))


### Performance Improvements

* **account:** extend parallel fetches for check-in support and site name ([e98c555](https://github.com/qixing-jk/all-api-hub/commit/e98c55551b1b7cb42a7a44d1728bbfbee9bb38a2))

## [1.30.0](https://github.com/qixing-jk/all-api-hub/compare/v1.29.0...v1.30.0) (2025-10-23)


### Features

* **account-mgmt:** simplify DelAccountDialog modal structure ([dca6c6b](https://github.com/qixing-jk/all-api-hub/commit/dca6c6bfece650aa263c7341ddac686479f7c0bc))
* **account:** refactor dialog layout and fix UI inconsistencies ([7f320ab](https://github.com/qixing-jk/all-api-hub/commit/7f320abe472e6f805d02d6e4257b1380c3724ab6))
* **account:** reorganize site info layout for tighter spacing ([de9fc0f](https://github.com/qixing-jk/all-api-hub/commit/de9fc0f4e6199d9740b5f0e50e2c3a1d61c0c1c7))
* **Alert:** replace semantic color variables with Tailwind color classes ([663fad1](https://github.com/qixing-jk/all-api-hub/commit/663fad195857910eb5cdca59d3d5b76cef3be09a))
* **dialog:** replace headlessui dialogs with custom Modal component ([a81da70](https://github.com/qixing-jk/all-api-hub/commit/a81da703d7c561187cb0a5b12d286e22a7f00de8))
* **dialog:** replace headlessui dialogs with reusable Modal component ([ce8f29b](https://github.com/qixing-jk/all-api-hub/commit/ce8f29bd6adcd5c2dbee37e01462ab5d73a0ec5c))
* **form:** migrate token management dialog inputs to FormField component ([2674063](https://github.com/qixing-jk/all-api-hub/commit/2674063f12370fdecb610a2ea12f2e9a9a44f3d3))
* **i18n:** add missing interpolation handler to return empty string ([166f2d3](https://github.com/qixing-jk/all-api-hub/commit/166f2d34b0555f39fe8cc91c7459e6f20a8bff51))
* **key-management:** refactor search input to use leftIcon prop ([d893613](https://github.com/qixing-jk/all-api-hub/commit/d8936133e85e02331ab1d3b76ed727a560ae9a44))
* **key-management:** replace custom buttons and inputs with UI components ([6e53939](https://github.com/qixing-jk/all-api-hub/commit/6e53939a8af9236530b467db327110158f864a11))
* **key-mgmt:** refactor token header layout for improved alignment ([6b956e0](https://github.com/qixing-jk/all-api-hub/commit/6b956e0f4b338c40bdade6b320df42acebeffdc1))
* **key-mgmt:** wrap key display in flex container for better alignment ([b566802](https://github.com/qixing-jk/all-api-hub/commit/b566802b48a9892a1804c49a1e24dfdfb2048edf))
* **newapi:** add validation for empty models list ([1cc101b](https://github.com/qixing-jk/all-api-hub/commit/1cc101b49b4206f91cd16713e6c5c53c84d028ce))
* **options:** remove focus styles from theme toggle button ([0025d77](https://github.com/qixing-jk/all-api-hub/commit/0025d77ecf615a7fc9f09114767f486e6d139977))
* **sidebar:** replace h2 and span with Heading3 component ([11f71b9](https://github.com/qixing-jk/all-api-hub/commit/11f71b906d0fa6854f1612d1f24832cb7c97a907))
* **ui:** add CardList and CardItem components ([6e71db0](https://github.com/qixing-jk/all-api-hub/commit/6e71db09bd604f5ab5c943e61aae6e3df0d27a4d))
* **ui:** add comprehensive UI component library ([5ec2415](https://github.com/qixing-jk/all-api-hub/commit/5ec2415f920bb2a95b55698c30d8b3fa51f8bbf3))
* **ui:** add EmptyState component and refactor UI components ([8f9dddb](https://github.com/qixing-jk/all-api-hub/commit/8f9dddb8076a27ca5712adad1106eb6d28cea063))
* **ui:** add new ToggleButton component and refactor UI elements ([a4027a6](https://github.com/qixing-jk/all-api-hub/commit/a4027a60584d4db9ed59bbac0e3306c7fd249d59))
* **ui:** adjust button hover state color and focus styles ([fca06c4](https://github.com/qixing-jk/all-api-hub/commit/fca06c4bbff0ce01ba5c8428bad883eeb5a810e9))
* **ui:** adjust small size button height to h-8 for consistency ([f4f159a](https://github.com/qixing-jk/all-api-hub/commit/f4f159adad3bf7d629f92ed229a59390bfd69849))
* **ui:** enhance Card components with padding and border props ([9cf0f10](https://github.com/qixing-jk/all-api-hub/commit/9cf0f104dec322260768d12c5a0a16befe12666f))
* **ui:** implement consistent card component system ([343f51b](https://github.com/qixing-jk/all-api-hub/commit/343f51b9c31d7e67d07f0886811913577e36696a))
* **ui:** implement size-based switch thumb positioning ([9bdd17b](https://github.com/qixing-jk/all-api-hub/commit/9bdd17b581bd09a35b817c9f3c45587da0767feb))
* **ui:** improve card layout and spacing consistency ([c7b1a32](https://github.com/qixing-jk/all-api-hub/commit/c7b1a32ddebd4d5062ea084176664027d3535e8b))
* **ui:** increase popup width from 400px to 410px ([3d6aa32](https://github.com/qixing-jk/all-api-hub/commit/3d6aa32ab1739f4295a49ecf890d7156c3c0ab57))
* **ui:** introduce reusable Card and Switch components ([4cc5b0c](https://github.com/qixing-jk/all-api-hub/commit/4cc5b0c620df348615ae6bdc64e78f1a71dd7517))
* **ui:** refactor card headers with CardTitle and CardDescription ([dc78508](https://github.com/qixing-jk/all-api-hub/commit/dc78508c51e104f431002442a6ffbb5b8e6db5a6))
* **ui:** rename padding size 'default' to 'md' and add empty default case ([9bcc700](https://github.com/qixing-jk/all-api-hub/commit/9bcc7006aed1bcb58c52216f3c4824cf44ea9478))
* **ui:** replace custom buttons with IconButton and Badge components ([ed1f0ce](https://github.com/qixing-jk/all-api-hub/commit/ed1f0ce3d272383d3c4e931fc3f42a39c2deeb35))
* **ui:** replace custom buttons with shared Button component ([55b9ea0](https://github.com/qixing-jk/all-api-hub/commit/55b9ea02d8b79dd72ce61135a18f004e0a3f87df))
* **ui:** replace custom components with shared UI library components ([93d59ef](https://github.com/qixing-jk/all-api-hub/commit/93d59ef72e3457b1fc6a04d15b9111b3bd375dae))
* **ui:** replace custom components with standardized UI components ([2be46b0](https://github.com/qixing-jk/all-api-hub/commit/2be46b0cb1c95b4c191e2ae75e9f4a886cc174f3))
* **ui:** replace custom div containers with Card components ([a633897](https://github.com/qixing-jk/all-api-hub/commit/a6338971f5c6bcb3faaabc217ad8ee5b99594c9f))
* **ui:** replace custom elements with shared UI components ([00aa8c9](https://github.com/qixing-jk/all-api-hub/commit/00aa8c97195cc9b101dcd6ea88bf606217b3766a))
* **ui:** replace native buttons with Button and IconButton components ([5969c9f](https://github.com/qixing-jk/all-api-hub/commit/5969c9f019098a878e2cf83a0e9850daf91f8b70))
* **ui:** replace native buttons with custom Button and IconButton components ([0d7a4a5](https://github.com/qixing-jk/all-api-hub/commit/0d7a4a53461d605679e70e6fe094ad2636710e7e))
* **ui:** replace native inputs with custom Input component ([4dd5e0e](https://github.com/qixing-jk/all-api-hub/commit/4dd5e0e1edd23d9f8f0e6a1f7320d87e1ca17143))
* **ui:** replace raw HTML elements with Typography components ([fb7f1b1](https://github.com/qixing-jk/all-api-hub/commit/fb7f1b1d10704092996b32a4df62b9e717733ca1))
* **ui:** restructure sorting priority settings with card component ([4ed62d9](https://github.com/qixing-jk/all-api-hub/commit/4ed62d927a8c5743766e54849c4111836846ceab))
* **ui:** standardize UI components and improve localization formatting ([486ae03](https://github.com/qixing-jk/all-api-hub/commit/486ae0342a8d57ed80860e946750430ed887a41c))


### Bug Fixes

* **about:** update PluginIntroCard with i18n support ([5239806](https://github.com/qixing-jk/all-api-hub/commit/5239806e6e56445e2ff87f0f574dc462e7d40502))
* **account-dialog:** replace Button with native button for SiteInfoInput ([911dc29](https://github.com/qixing-jk/all-api-hub/commit/911dc29c7089d95b9ef5b96dcb2922fc4752964f))
* **AccountDialog:** remove redundant overflow-y-auto from modal panel class ([f5972c1](https://github.com/qixing-jk/all-api-hub/commit/f5972c16a5af848b30a95c5366cd795bc2d500c8))
* **account:** remove redundant padding class from notes textarea ([f2e83e6](https://github.com/qixing-jk/all-api-hub/commit/f2e83e6f8f5af79e54788341309bbf4a943f4bc3))
* **account:** remove unnecessary flex-1 class from site name container ([4182ffe](https://github.com/qixing-jk/all-api-hub/commit/4182ffee235405b2bbe49f2e469ce2bd55e43fc7))
* add dark mode support for language switcher icon ([f87b2f6](https://github.com/qixing-jk/all-api-hub/commit/f87b2f66b2b659686d4d7ad05270630d833719b8))
* **Alert:** correct ref types for AlertTitle and AlertDescription ([0d4830c](https://github.com/qixing-jk/all-api-hub/commit/0d4830cb8fcade5e62869a505ab812b830f45a95))
* **api:** correct check-in logic and sorting priority ([34def7f](https://github.com/qixing-jk/all-api-hub/commit/34def7f9cf63bd41caf059ae4ed307ed7070073c))
* **balance:** replace custom Button with native button element ([6460aeb](https://github.com/qixing-jk/all-api-hub/commit/6460aeb0593b7dbd7b062e497b32aea9f159aca4))
* **button:** ensure type attribute defaults to "button" when not provided ([0eeb58e](https://github.com/qixing-jk/all-api-hub/commit/0eeb58e4453ba7895e06ccfc2ce7b2c57098108b))
* **card:** remove unused `asChild` prop from CardProps interface ([7446818](https://github.com/qixing-jk/all-api-hub/commit/7446818fffd4af61b1769548ee435bcae53ab8d5))
* **CopyKeyDialog:** remove redundant padding from content container ([76895cc](https://github.com/qixing-jk/all-api-hub/commit/76895cc7e5bedbcfc58a87211b946b8e7832ebec))
* correct Modal imports to use named imports ([96fe36c](https://github.com/qixing-jk/all-api-hub/commit/96fe36cd8b30ebef093b0ada637f53a8da10b16c))
* correct translation keys for toast messages in settings ([609dd40](https://github.com/qixing-jk/all-api-hub/commit/609dd4069bac0c82c961593763e26aa24aa63125))
* **key-management:** ensure refresh button displays correct state with account ([84091ee](https://github.com/qixing-jk/all-api-hub/commit/84091ee18cce2b6b5315678064fe39708c9e6a95))
* **key-mgmt:** remove redundant search input styling and icon positioning ([1b94d7e](https://github.com/qixing-jk/all-api-hub/commit/1b94d7e33fb8ca9dd1b5cbb33876152e1f128f72))
* **modal:** remove redundant styling classes from Modal components ([1161066](https://github.com/qixing-jk/all-api-hub/commit/11610665cc6b446b66197347652854c1431adfbd))
* **NewApiSettings:** correct password toggle icon vertical alignment ([77881cf](https://github.com/qixing-jk/all-api-hub/commit/77881cfab526c1a0b109956e684cb0f207c363ef))
* remove duplicate chevron icon in Select component ([adb1fbe](https://github.com/qixing-jk/all-api-hub/commit/adb1fbef9182495e30ce476478b1268a0f4c5ed7))
* remove fixed dimensions from CherryIcon components ([6e80244](https://github.com/qixing-jk/all-api-hub/commit/6e8024479db146c1f0057585158d9c7bba27a687))
* remove semantic color tokens from design system ([97a3a84](https://github.com/qixing-jk/all-api-hub/commit/97a3a84a23a9d892458579c0fbd7d9aa21e9aead))
* replace Link component with native anchor tag in SiteInfo ([53c0f19](https://github.com/qixing-jk/all-api-hub/commit/53c0f19fecbd527708f77e1785959bc4074c95ba))
* **sidebar:** adjust mobile overlay opacity and z-index for better UX ([33c20f7](https://github.com/qixing-jk/all-api-hub/commit/33c20f7d6dc21408194beda67f65fc8d9f91555a))
* **typography:** remove default weight to enable variant-specific styling ([f0921cd](https://github.com/qixing-jk/all-api-hub/commit/f0921cd30a12c960c9c7eea332cee6ee30b32123))
* **typography:** remove unused `Label` component and its export ([351ba18](https://github.com/qixing-jk/all-api-hub/commit/351ba189ffcc6246f82bb205d5ec297bbaf9bcf7))

## [1.29.0](https://github.com/qixing-jk/all-api-hub/compare/v1.28.0...v1.29.0) (2025-10-22)


### Features

* **navigation:** add popup detection and auto-close functionality ([2ce9a49](https://github.com/qixing-jk/all-api-hub/commit/2ce9a49a01548737ac646d192e0ce19f8ec714f4))
* **popup:** add mobile responsive layout to prevent zoom requirement ([91f7ffa](https://github.com/qixing-jk/all-api-hub/commit/91f7ffa77ca9248c5bfea13e902d09a5c2f5eede))

## [1.28.0](https://github.com/qixing-jk/all-api-hub/compare/v1.27.0...v1.28.0) (2025-10-21)


### Features

* **auto-detect:** improve tab detection by using active tab as fallback ([91099d6](https://github.com/qixing-jk/all-api-hub/commit/91099d612bd4c51d33d37d3e461ac1920b29a65b))
* **browser:** enhance browser API fallback with chrome preference ([ee1c1cd](https://github.com/qixing-jk/all-api-hub/commit/ee1c1cd171cfec08e08c69d919ddaf71db11f960))
* **device:** add DeviceContext for responsive device detection ([7ccc0f0](https://github.com/qixing-jk/all-api-hub/commit/7ccc0f0cb9adfce06f42636b01a40407eab4d9bd))
* **drag-drop:** enhance mobile touch support and remove unused CSS ([416be3a](https://github.com/qixing-jk/all-api-hub/commit/416be3a706cba608660ebdf0ff671542dc462bc8))
* implement cross-platform auto-detect with smart fallback logic ([94c822b](https://github.com/qixing-jk/all-api-hub/commit/94c822bcdfc6803e861edd98775fd864eaf236da))
* migrate from chrome.* to browser.* API with improved error handling ([945ed4c](https://github.com/qixing-jk/all-api-hub/commit/945ed4c1890220c13c515ca274abdb14712477e9))
* **mobile:** Ensure compatibility with mobile devices in terms of features and user interface design ([#62](https://github.com/qixing-jk/all-api-hub/issues/62)) ([f95bcd4](https://github.com/qixing-jk/all-api-hub/commit/f95bcd49c75f9762ddcef40e80ab8ebe017ff4c4))
* **mobile:** implement responsive design improvements across UI ([f702eb0](https://github.com/qixing-jk/all-api-hub/commit/f702eb01b5e734390f03b9aae07a2fa0ac1bf527))
* **mobile:** improve responsive layout for model and key components ([1aa6fad](https://github.com/qixing-jk/all-api-hub/commit/1aa6fadc86e98a9aa4ff524d18ffa36eadd6f787))
* **mobile:** improve SortingCriteriaItem mobile responsiveness ([e210c8a](https://github.com/qixing-jk/all-api-hub/commit/e210c8ab8712fffd156ed1fa618d3c635d0e76fd))
* **mobile:** improve touch device support in account management ([1484577](https://github.com/qixing-jk/all-api-hub/commit/1484577df1cb6778c725c69347e5c0d9ee8f06ff))
* restrict Firefox account warning to desktop only ([1938d2c](https://github.com/qixing-jk/all-api-hub/commit/1938d2c1293a389b138e5f7b503b8d08c1cc9506))
* **ui:** improve responsive layout for account list items ([1dfb05b](https://github.com/qixing-jk/all-api-hub/commit/1dfb05bd017cb066ff337ff593d0cfa46d6fd709))


### Bug Fixes

* **account-dialog:** ensure async handling of login tab opening ([cfe4e6a](https://github.com/qixing-jk/all-api-hub/commit/cfe4e6a31f007feb9729384639a1dac0d377590f))
* **browser:** improve error handling and type consistency in API utils ([6133ca3](https://github.com/qixing-jk/all-api-hub/commit/6133ca30a1ec7384adb85f56cd95d53b1c3c3896))
* **config:** enable minification in production builds ([78ab9ca](https://github.com/qixing-jk/all-api-hub/commit/78ab9ca230acfe0ce02b0c27a3ce9644bf0d2cc8))
* correct responsive padding regression in ThemeToggle ([9ac8481](https://github.com/qixing-jk/all-api-hub/commit/9ac8481bc7a567ef9367f684a10324db332f2c27))
* **device:** align breakpoint with Tailwind's responsive utilities ([2d44555](https://github.com/qixing-jk/all-api-hub/commit/2d4455563d1f58874d2bfcc0065546b2da1d5997))
* **eslint:** correct file pattern to exclude non-TypeScript files ([56a86c2](https://github.com/qixing-jk/all-api-hub/commit/56a86c2827a0f5ce5d6c4aa74fe774ca11ff5381))
* handle undefined userData in background service ([0e21a5d](https://github.com/qixing-jk/all-api-hub/commit/0e21a5db326213a19a1a5a3db8ea6d8e5b906c82))
* **i18n:** correct translation key path in help button label ([a5a12e0](https://github.com/qixing-jk/all-api-hub/commit/a5a12e0018d09da273cfc761f740854b7c524259))
* prevent unnecessary re-renders in UserPreferencesContext ([a6aaaa6](https://github.com/qixing-jk/all-api-hub/commit/a6aaaa6063427581237d39aa85ee0906e4111170))
* reliably resolve tabId after window creation ([64961c1](https://github.com/qixing-jk/all-api-hub/commit/64961c16879a097f99ac8841ca94c5853cafcd35))
* remove undefined union type from sendResponse parameter ([9002db9](https://github.com/qixing-jk/all-api-hub/commit/9002db9fe9ceae1e82927155cecefc1d02229da5))
* remove unnecessary dependency in account data cleanup effect ([5a2e6a3](https://github.com/qixing-jk/all-api-hub/commit/5a2e6a30d282b87cb847d5af730db6c07c081132))
* **ui:** prevent button border spin during refresh ([80da861](https://github.com/qixing-jk/all-api-hub/commit/80da861f43469405a8f590c2283046585b29f932))

## [1.27.0](https://github.com/qixing-jk/all-api-hub/compare/v1.26.0...v1.27.0) (2025-10-20)


### Features

* auto-close AccountDialog after successful auto-config to New API ([d98f9f7](https://github.com/qixing-jk/all-api-hub/commit/d98f9f7328f51300d3b7105881b5b65b85a3e15b))
* **i18n:** add error details to account update failure messages ([0bb746a](https://github.com/qixing-jk/all-api-hub/commit/0bb746aea3c4288f37a4f976de3645938a5758bd))
* **i18n:** implement dynamic locale resource loading ([6f78249](https://github.com/qixing-jk/all-api-hub/commit/6f7824904763ab1262443c06ebbdffae4a8d8f43))
* **ModelItem:** add aria attributes to expand button ([8dd34ea](https://github.com/qixing-jk/all-api-hub/commit/8dd34ea22416f162b9fc3ec281c74fa598df6db8))


### Bug Fixes

* **account:** add error handling utility import ([20adedb](https://github.com/qixing-jk/all-api-hub/commit/20adedb3da032baec6a98d8af30b4e94733adf4b))
* **account:** replace hardcoded error messages with i18n translations ([20dee02](https://github.com/qixing-jk/all-api-hub/commit/20dee025e051e63bf33bec14572fc49b074c101d))
* **account:** replace hardcoded validation messages with i18n keys ([bfce6b8](https://github.com/qixing-jk/all-api-hub/commit/bfce6b8b4c9c9c615d0cc6c8c677b72946033d97))
* add i18n internationalization to accountOperations.ts service ([27e31f6](https://github.com/qixing-jk/all-api-hub/commit/27e31f6380fe0c6d89def9b75c18dbf3d8dfbea9))
* **i18n:** add internationalization support for error messages ([3d85dd4](https://github.com/qixing-jk/all-api-hub/commit/3d85dd404368cbd9a03831474c40d6621496eeef))
* **i18n:** add missing "resetting" translation key in en and zh_CN locales ([21073e4](https://github.com/qixing-jk/all-api-hub/commit/21073e44a5294b95a8f8d0a9e4a78096ccab9f44))
* **locales:** correct currency switch template syntax for en/zh_CN ([fcb8c4b](https://github.com/qixing-jk/all-api-hub/commit/fcb8c4b59ae4d90ab5a6f5e72b790207e6f43d60))

## [1.26.0](https://github.com/qixing-jk/all-api-hub/compare/v1.25.0...v1.26.0) (2025-10-19)


### Features

* add unified service response type definitions ([d7a3bbe](https://github.com/qixing-jk/all-api-hub/commit/d7a3bbe85b7392c84bb36cc4949e8cef6eb37404))


### Bug Fixes

* **account:** add i18n support for error messages ([4be6b46](https://github.com/qixing-jk/all-api-hub/commit/4be6b46aee8a3d3d846b9b7a7864f05a5d77f151))
* **account:** update default token generation logic ([56d5b41](https://github.com/qixing-jk/all-api-hub/commit/56d5b41327fcb8210fa29a44df442f2f8092a975))
* **i18n:** replace hardcoded Chinese strings with i18n keys in newApiService ([aa51099](https://github.com/qixing-jk/all-api-hub/commit/aa51099d3274b54976993a6298f73900300eb180))
* **i18n:** replace hardcoded Chinese strings with i18n keys in newApiService and autoDetectUtils ([60b847c](https://github.com/qixing-jk/all-api-hub/commit/60b847c1219e8f34bc7a25667839ebe67924f5f9))

## [1.25.0](https://github.com/qixing-jk/all-api-hub/compare/v1.24.0...v1.25.0) (2025-10-18)


### Features

* improve WebDAV settings form accessibility ([3948a2a](https://github.com/qixing-jk/all-api-hub/commit/3948a2a73b6aa6c7c9e6fe65771700fe355ba71b))
* **model-list:** hide empty providers in model selection ([a30a1ba](https://github.com/qixing-jk/all-api-hub/commit/a30a1ba8b94ca02ccf9b660062854dd6e5555e93))


### Bug Fixes

* **i18n:** Replace hardcoded Chinese string in TokenHeader toast with translation key ([ea53487](https://github.com/qixing-jk/all-api-hub/commit/ea534873a291b6a8dfeb5e748e881604790b0d3e))
* **i18n:** Replace hardcoded Chinese strings in cherryStudio.ts with proper i18n keys ([2a88ffc](https://github.com/qixing-jk/all-api-hub/commit/2a88ffcd47ef37ffdd49c3406c08e57d2468c151))
* **i18n:** Replace hardcoded toast strings with translation keys in useImportExport hook ([89a1605](https://github.com/qixing-jk/all-api-hub/commit/89a1605cc87c1115a95d4da0d741296972fe6f03))
* **i18n:** update success and failure messages in WebDAV and AddTokenDialog components; add new translations for copy URL and exporting ([05b6b6b](https://github.com/qixing-jk/all-api-hub/commit/05b6b6bc4c51806e3345664cc22e50414a16ee23))
* incorrect i18n key in AddTokenDialog component ([37d38e1](https://github.com/qixing-jk/all-api-hub/commit/37d38e1f1c9023488340d2a0b457b61845512029))
* replace hardcoded Chinese strings with i18n translation keys in accountOperations.ts ([eef6b27](https://github.com/qixing-jk/all-api-hub/commit/eef6b27cf09bb6879c84e80e416fb7dd7599b499))
* Replace hardcoded toast strings with translation keys in WebDAVSettings.tsx ([03cf97c](https://github.com/qixing-jk/all-api-hub/commit/03cf97c533799c11dfddde7adbf8845fe1230c09))

## [1.24.0](https://github.com/qixing-jk/all-api-hub/compare/v1.23.2...v1.24.0) (2025-10-16)


### Features

* **i18n:** add health status translation keys and refactor error messages ([d3ea168](https://github.com/qixing-jk/all-api-hub/commit/d3ea168f1accc753f63701511dc34a4663a95535))
* **i18n:** add refresh partial skipped status message ([31d3d27](https://github.com/qixing-jk/all-api-hub/commit/31d3d27ad220cf1cd6df000a5c9d4c1183f10d22))
* **i18n:** add translations for site info health status and current site ([15d8bed](https://github.com/qixing-jk/all-api-hub/commit/15d8bed5d040c8493ea67b0aeae42807af97d2e0))
* **i18n:** add translations for site info health status and current site ([be14335](https://github.com/qixing-jk/all-api-hub/commit/be14335392576903852e11abc714b20a6ff0297d))
* **i18n:** implement i18n for toast messages and function return values ([b622d5e](https://github.com/qixing-jk/all-api-hub/commit/b622d5e315841c0e6cf6fea15ae1928aa7591332))
* **i18n:** integrate dayjs locale with language switching ([e40a642](https://github.com/qixing-jk/all-api-hub/commit/e40a642f6fe6c72ecbad1f527d53bd1901d39cde))

## [1.23.2](https://github.com/qixing-jk/all-api-hub/compare/v1.23.1...v1.23.2) (2025-10-16)


### Bug Fixes

* **api:** correct currency conversion logic for CNY ([daebcc0](https://github.com/qixing-jk/all-api-hub/commit/daebcc026d90cfe5c6bee8d5e4ae5406bd6a66b8))

## [1.23.1](https://github.com/qixing-jk/all-api-hub/compare/v1.23.0...v1.23.1) (2025-10-16)


### Bug Fixes

* **api:** add exchange rate support for amount extraction ([a7ce101](https://github.com/qixing-jk/all-api-hub/commit/a7ce101780bb33e07c6ad35d7f36417128d005ae))

## [1.23.0](https://github.com/qixing-jk/all-api-hub/compare/v1.22.0...v1.23.0) (2025-10-15)


### Features

* **about:** remove all features and conditionally render feature section ([e62dc49](https://github.com/qixing-jk/all-api-hub/commit/e62dc4966d0cf8e130ae81b4edd7a7cc89692487))
* **api:** improve channel naming logic and default token generation ([498a7d5](https://github.com/qixing-jk/all-api-hub/commit/498a7d5fe50c01b66260768fb55c1aa7e2436fa1))
* **i18n:** add Chinese and English localization support ([dc65dfc](https://github.com/qixing-jk/all-api-hub/commit/dc65dfc144308d1b18d1d3533c4a2751c56855d4))
* **i18n:** add comprehensive localization support for UI components ([a39f2e3](https://github.com/qixing-jk/all-api-hub/commit/a39f2e3f79e75d17b5c5bf1643a10ce4896dc0ca))
* **i18n:** add comprehensive localization support for UI components ([3963116](https://github.com/qixing-jk/all-api-hub/commit/39631162638bfa9bf1639d053cec832fc95173d3))
* **i18n:** add dynamic page title support for all entry points ([4fb4d43](https://github.com/qixing-jk/all-api-hub/commit/4fb4d43b777c08016f8a7ecb01a9fc7e6b0eb44f))
* **i18n:** add internationalization support ([d388a57](https://github.com/qixing-jk/all-api-hub/commit/d388a574bda25701e7dd38bfa59ba98d4705d8b8))
* **i18n:** add internationalization support ([17be2ef](https://github.com/qixing-jk/all-api-hub/commit/17be2ef083755b2ebef2bb013496edc6fed47346))
* **i18n:** add internationalization support ([c2d2f9b](https://github.com/qixing-jk/all-api-hub/commit/c2d2f9be4f276ac086b6e9d884533e553500d8ec))
* **i18n:** add internationalization support for account dialog and related ([e95b20a](https://github.com/qixing-jk/all-api-hub/commit/e95b20a1968a7572628e0019339f97beb7929846))
* **i18n:** add internationalization support for account management ([25c9b8e](https://github.com/qixing-jk/all-api-hub/commit/25c9b8e747fc9b084c1fcb825f685ef984981233))
* **i18n:** add internationalization support for manifest ([b8226d3](https://github.com/qixing-jk/all-api-hub/commit/b8226d3720a44ec1c8c852e6847719f255c1c6c5))
* **i18n:** add internationalization support for settings and about pages ([1488cc5](https://github.com/qixing-jk/all-api-hub/commit/1488cc5d06b8d27335c7b984f75b4c35ab1e3a2f))
* **i18n:** add language switching support with Suspense loading ([71aa893](https://github.com/qixing-jk/all-api-hub/commit/71aa893150fe5d157bad3248c1f4116dc85119a5))
* **i18n:** restructure about page tech stack section and update intro ([27537f0](https://github.com/qixing-jk/all-api-hub/commit/27537f0805aaf795103651804ab9e3d056de6908))
* improve internationalization for About page and billing modes ([33414a8](https://github.com/qixing-jk/all-api-hub/commit/33414a8c1d593bbfd54073165a876a648df04ad7))


### Bug Fixes

* **account:** ensure checkSupport fallback and remove unused param in token gen ([d99a9eb](https://github.com/qixing-jk/all-api-hub/commit/d99a9eb4404ccef46ffcaa76442dca7dfaf0a2d3))
* **account:** include today_income in AccountData and sync operations ([2b7dc8e](https://github.com/qixing-jk/all-api-hub/commit/2b7dc8e0447d4ce7c6d2620dbb62b73dd692afef))
* **api:** improve auth handling and error logging ([ee3c63a](https://github.com/qixing-jk/all-api-hub/commit/ee3c63a1b02b962c75bc67dd3ab2d46153e360cc))
* complete internationalization for remaining hardcoded text ([efe28dc](https://github.com/qixing-jk/all-api-hub/commit/efe28dc57a4e1a3b8c2944e62874d6c069a598d1))
* **config:** add empty descriptions to browser and sidebar action commands ([3a0c227](https://github.com/qixing-jk/all-api-hub/commit/3a0c2279405905b8ae5e5acd8f60f994ad7bc4ae))
* prevent success message when no accounts are refreshed ([3053d42](https://github.com/qixing-jk/all-api-hub/commit/3053d42ef04cf6617833edf37bdf3efba2d76154))
* remove unused translation params in model list components ([4b7d5b6](https://github.com/qixing-jk/all-api-hub/commit/4b7d5b6785ebda6d2e859f75b4209c0853a6d51e))
* **tooltip:** prevent horizontal overflow by limiting max width to 90vw ([37e5eae](https://github.com/qixing-jk/all-api-hub/commit/37e5eae10b3f54b10b4dabff5bdb7f70e98d7728))
* **ui:** restore incorrect style changes made during i18n process ([674cdfe](https://github.com/qixing-jk/all-api-hub/commit/674cdfeeb7c3f13191214ffb312b403f2634b280))

## [1.22.0](https://github.com/qixing-jk/all-api-hub/compare/v1.21.0...v1.22.0) (2025-10-15)


### Features

* **account:** add today_total_income field and income display UI ([f96af58](https://github.com/qixing-jk/all-api-hub/commit/f96af581b7e682deea42358da22d86a79a1a346b))
* **account:** add today's income display with animated value component ([76420f4](https://github.com/qixing-jk/all-api-hub/commit/76420f4b5ab63a15162931ad8d80a3145620247f)), closes [#50](https://github.com/qixing-jk/all-api-hub/issues/50)
* **account:** support redemption code type recharge ([93cca65](https://github.com/qixing-jk/all-api-hub/commit/93cca65c20294845d47d42903512c36ce1c35f52))
* **api:** add LogType enum and update log-related interfaces ([07828ac](https://github.com/qixing-jk/all-api-hub/commit/07828ac90af9a78e5659be24222fab35e8a548c2))
* **api:** add today income tracking and amount extraction utility ([4835a33](https://github.com/qixing-jk/all-api-hub/commit/4835a33d3f80eaaecb0d612f54d3063e20521533))
* **api:** add today income tracking and refactor type definitions ([736a5da](https://github.com/qixing-jk/all-api-hub/commit/736a5dae9199614f7a01531aee146394fea9df05))
* **api:** narrow query scope to consume logs only ([56fa0f2](https://github.com/qixing-jk/all-api-hub/commit/56fa0f243e845b4a151d5fa3eb164518b6177ce0))
* **config:** remove default keybindings and descriptions for commands ([5ab5a69](https://github.com/qixing-jk/all-api-hub/commit/5ab5a695403ce4c9727cb19837541ce80f81e253))
* **ui:** adjust AccountListItem padding and height ([86da034](https://github.com/qixing-jk/all-api-hub/commit/86da0349d854c02a5397d1e5c46f6b11d8d3d91c))
* **ui:** improve layout responsiveness and text truncation ([ac6c2d4](https://github.com/qixing-jk/all-api-hub/commit/ac6c2d4588e14d43116dfaf4fa311a43f0dd82f6))


### Bug Fixes

* **account:** correct check-in UI rendering logic for custom URLs ([9d1cd98](https://github.com/qixing-jk/all-api-hub/commit/9d1cd988432a616c61188e2deaadac63d59f214e))
* **api:** correct checkin field name and return structure ([8e4e2f3](https://github.com/qixing-jk/all-api-hub/commit/8e4e2f31abd20350c27e7c6625c91ff3b65bb40e))
* resolve spinner and currency suffix overlap in recharge ratio input ([19a92d9](https://github.com/qixing-jk/all-api-hub/commit/19a92d9f286364cfa5835f30378531d2e2b75d38))
* **tooltip:** prevent tooltip overflow by adding max-width constraint ([d1cf0b4](https://github.com/qixing-jk/all-api-hub/commit/d1cf0b42388d8cac74d7fdd8e6ddb6fb98fe0288))

## [1.21.0](https://github.com/qixing-jk/all-api-hub/compare/v1.20.0...v1.21.0) (2025-10-14)


### Features

* add favicon and extension icons to popup, options and sidepanel ([7f4f28b](https://github.com/qixing-jk/all-api-hub/commit/7f4f28b59345f70ceb2c43e39d645f8281559d93)), closes [#40](https://github.com/qixing-jk/all-api-hub/issues/40)
* **api:** replace Proxy with direct function wrapping to avoid background errors ([0d6654b](https://github.com/qixing-jk/all-api-hub/commit/0d6654bf7eb2a7147873ca404a0d4b594a9e5026))
* **config:** add keyboard shortcuts for sidebar and popup actions ([79f3817](https://github.com/qixing-jk/all-api-hub/commit/79f381763f55bdb2cc5bb0a0e3a81d9b4f626b9e)), closes [#42](https://github.com/qixing-jk/all-api-hub/issues/42)
* migrate from Plasmo to WXT framework ([9abe559](https://github.com/qixing-jk/all-api-hub/commit/9abe559d7d04492d3232b75788ea5d32109731b7))
* **ui:** update page titles for popup, options and sidepanel entrypoints ([de304e2](https://github.com/qixing-jk/all-api-hub/commit/de304e224c0fa7dc1fde8189581321ae58836c69))


### Bug Fixes

* **content:** correct script type and import path for API service ([c221e63](https://github.com/qixing-jk/all-api-hub/commit/c221e638f09d85316cf502ddc1cb974745655016))

## [1.20.0](https://github.com/qixing-jk/all-api-hub/compare/v1.19.0...v1.20.0) (2025-10-14)


### Features

* **account-mgmt:** add refresh functionality to balance and health indicators ([a2e9c59](https://github.com/qixing-jk/all-api-hub/commit/a2e9c59125a5adb70c3e444e09761dc98073862d))
* **account:** add wrapperClassName to Tooltip for consistent icon alignment ([cb414cd](https://github.com/qixing-jk/all-api-hub/commit/cb414cde087af7a929fc8e505ce603f9fb86b664))
* **account:** simplify menu item labels and adjust menu width ([66800d3](https://github.com/qixing-jk/all-api-hub/commit/66800d3fb7c766cb81660a8399a5edcd3557d5d4))
* **newApiService:** enhance channel import with model list comparison ([a1b2040](https://github.com/qixing-jk/all-api-hub/commit/a1b2040c5d4111fe3fe8e3196cbfa8da03e616ee))
* **newApiService:** update groups type and add error handling ([edd3465](https://github.com/qixing-jk/all-api-hub/commit/edd34652cc57fdde4c3524384836b188a65ada74))
* **Tooltip:** add wrapperClassName prop and reorder imports ([32ef60c](https://github.com/qixing-jk/all-api-hub/commit/32ef60c63f8caa434209306ce2735dffb8764655))
* **Tooltip:** improve Tooltip with better ID generation and element type ([c4ff71b](https://github.com/qixing-jk/all-api-hub/commit/c4ff71bb2f79a9d77b261885fbadccfa21ff1932))
* **ui:** refactor action buttons with unified UI and smart key handling ([83df337](https://github.com/qixing-jk/all-api-hub/commit/83df337029aa233729720a4b40028478322b87a7)), closes [#44](https://github.com/qixing-jk/all-api-hub/issues/44) [#45](https://github.com/qixing-jk/all-api-hub/issues/45)

## [1.19.0](https://github.com/qixing-jk/all-api-hub/compare/v1.18.0...v1.19.0) (2025-10-13)


### Features

* add dark mode support to all components ([5e88dfd](https://github.com/qixing-jk/all-api-hub/commit/5e88dfd1a39c8a3ae7f0136a068f3dc5fab26c55))
* add theme toggle components for display settings ([393e8a6](https://github.com/qixing-jk/all-api-hub/commit/393e8a6116ce78d0fd7fc60e01a2c1fbfdbaa11e))
* **api:** enhance API proxy with type safety and external hints ([e44a131](https://github.com/qixing-jk/all-api-hub/commit/e44a131a0327da5d66b068cfe933eb18b4669794))
* implement theme system with dark/light/system mode support ([32efede](https://github.com/qixing-jk/all-api-hub/commit/32efedec9eb8bff58c568cea48fbfd86a8ad449f))
* **manifest:** add sidebar action configuration ([b925d05](https://github.com/qixing-jk/all-api-hub/commit/b925d05b2b23555296a946435393951e66faa269))
* optimize token data loading with useCallback ([17dbb91](https://github.com/qixing-jk/all-api-hub/commit/17dbb911e68b4c43fe010cc3ae0390ca0809154e))
* **styles:** add dark mode support and extended color palette ([c08f0ec](https://github.com/qixing-jk/all-api-hub/commit/c08f0eca0dfd8a9072d5cef4f9938223cb546237))
* **theme:** enhance theme toggle components with descriptions & UI polish ([698cd94](https://github.com/qixing-jk/all-api-hub/commit/698cd94bbf5c28f14bba189b237d1bf784898a90))
* **toast:** introduce theme-aware toaster component ([44966e5](https://github.com/qixing-jk/all-api-hub/commit/44966e5607e8e48a577b80479da05d905051598f))
* **types:** enforce required `authType` in API config interface ([c60b47e](https://github.com/qixing-jk/all-api-hub/commit/c60b47eae130a6e32ae63290aa8f74c0fa4bf246))

## [1.18.0](https://github.com/qixing-jk/all-api-hub/compare/v1.17.0...v1.18.0) (2025-10-13)


### Features

* **account:** add custom check-in button with Yen icon ([538b784](https://github.com/qixing-jk/all-api-hub/commit/538b784d7e38ce4d3e6cc5f47a960cb47d4c481d))
* **account:** replace boolean check-in flag with comprehensive CheckInConfig ([a007916](https://github.com/qixing-jk/all-api-hub/commit/a007916c2dd2202391a6288adb9ec82b7f954716))
* **config:** implement versioned configuration migration system ([01ec27f](https://github.com/qixing-jk/all-api-hub/commit/01ec27fdae6480e05a18cf6cd32e4fad87168819))
* implement refresh mechanism via URL hash parameter ([a816312](https://github.com/qixing-jk/all-api-hub/commit/a816312dcb7bb1bc0b386a555e9f421fc30a8bc3))
* **navigation:** implement reusable Chrome API wrapper functions ([2ccdda5](https://github.com/qixing-jk/all-api-hub/commit/2ccdda5169bf838c9d0d28bbf8950e05bceb7ba8)), closes [#43](https://github.com/qixing-jk/all-api-hub/issues/43)
* **sorting:** add custom check-in URL sorting criteria ([6c3a113](https://github.com/qixing-jk/all-api-hub/commit/6c3a113845c46e7940843c492e17c8960be3621b))
* **tooltip:** center children content in container ([d299bbc](https://github.com/qixing-jk/all-api-hub/commit/d299bbc0114c2e4bbbbcc1065e0b9258b304c04d))
* **ui:** standardize dialog width using max-w-md class ([10f7f45](https://github.com/qixing-jk/all-api-hub/commit/10f7f451b647b8553850eecee19be7e40faf9ca3))


### Bug Fixes

* **account:** correct check-in detection logic and default state ([8e5a960](https://github.com/qixing-jk/all-api-hub/commit/8e5a960b5fb1938f4376da47351a576fedb2709e))
* **account:** pass custom check-in URL to openCheckInPage handler ([039f114](https://github.com/qixing-jk/all-api-hub/commit/039f114cd3e489f087950288bd3604bebf628d38)), closes [#46](https://github.com/qixing-jk/all-api-hub/issues/46)
* **Tooltip:** ensure tooltip visibility by adding high z-index default ([0489f08](https://github.com/qixing-jk/all-api-hub/commit/0489f0808e8e0fa3e21249e782c4eae4593d9193))

## [1.17.0](https://github.com/qixing-jk/all-api-hub/compare/v1.16.0...v1.17.0) (2025-10-12)


### Features

* **account:** add authentication type selection support ([09d26fe](https://github.com/qixing-jk/all-api-hub/commit/09d26feabb23ad9553ac20e515a6c55d7b043fef))
* **account:** add conditional rendering for access token field based on auth type ([b4e54d6](https://github.com/qixing-jk/all-api-hub/commit/b4e54d644b4c29ade07980650c294cf53a7abb71))
* **account:** rename UrlInput to SiteInfoInput and improve auth type labeling ([453783d](https://github.com/qixing-jk/all-api-hub/commit/453783d26f999e69fbb6be854bbebe7ddc7efcb1))
* **api:** add generic fetchApi utility and update channel creation ([b00fb0d](https://github.com/qixing-jk/all-api-hub/commit/b00fb0d7519e37d2eea9de85c1de7c89fec5aa0b))
* **api:** add support for 'none' auth type and refactor auth options ([43561b4](https://github.com/qixing-jk/all-api-hub/commit/43561b4067bb49c7fe6fa81a848103f88794ad2c))
* **api:** modify all API calls to accept optional authType parameter ([cf568b8](https://github.com/qixing-jk/all-api-hub/commit/cf568b8df813acfa3c3494cb5fafa3365cd304b9))
* **siteType:** add UNKNOWN_SITE constant and rule ([1324203](https://github.com/qixing-jk/all-api-hub/commit/1324203ed5191c24adce3b82b3a404f4fff36980))
* **tooltip:** migrate to react-tooltip library to resolve overflow issues ([447a52b](https://github.com/qixing-jk/all-api-hub/commit/447a52b94c98d1306ab7d3b7841024d1a48531f3))
* **ui:** add popup dimension constants and refactor tooltip positioning ([92fd6d2](https://github.com/qixing-jk/all-api-hub/commit/92fd6d2dcf4525b21da32454c932a55f690ef45c))


### Bug Fixes

* **siteType:** correct default usage path from /log to /console/log ([5f32eda](https://github.com/qixing-jk/all-api-hub/commit/5f32eda87bf9a8e2cbc3884dba5d737d73f6581d))

## [1.16.0](https://github.com/qixing-jk/all-api-hub/compare/v1.15.0...v1.16.0) (2025-10-12)


### Features

* **account:** add auto-configuration to New API feature ([c5da075](https://github.com/qixing-jk/all-api-hub/commit/c5da0757aecf311814999f3be7ad6de07d2a1083))
* **account:** add check-in functionality for site accounts ([76c5b59](https://github.com/qixing-jk/all-api-hub/commit/76c5b596286bbc916bc5fc10c8852f6fa033c6f1))
* **account:** add check-in priority to account sorting logic ([3dd6615](https://github.com/qixing-jk/all-api-hub/commit/3dd6615330b8569ec020db048e50748576c4bba4))
* **account:** support single account conversion in convertToDisplayData ([ce5638e](https://github.com/qixing-jk/all-api-hub/commit/ce5638ea9e1bda2121dc5ca4952120e3bc43ff57))
* **deps:** add [@dnd-kit](https://github.com/dnd-kit) packages for drag-and-drop functionality ([5489fe7](https://github.com/qixing-jk/all-api-hub/commit/5489fe733166d8630c981f11753a8493445def9e))
* **sorting:** implement customizable sorting priority system ([40e0884](https://github.com/qixing-jk/all-api-hub/commit/40e0884b2e78401f60082c68501467952488e6e2))
* **ui:** standardize dialog width using container class ([8d6a777](https://github.com/qixing-jk/all-api-hub/commit/8d6a777f0b32ae977c71c3bec8d5725abfe0d721))
* **ui:** update auto-config text to specify New API target ([4286f70](https://github.com/qixing-jk/all-api-hub/commit/4286f70b22e220b56c10ce8e2519f952b0498851))

## [1.15.0](https://github.com/qixing-jk/all-api-hub/compare/v1.14.0...v1.15.0) (2025-10-11)


### Features

* **account:** centralize toaster in AccountManagementProvider ([c61ed38](https://github.com/qixing-jk/all-api-hub/commit/c61ed38a85c311f876e255287ae1620ccd4dec5a))
* **ui:** wrap token form in container with vertical spacing ([9434f1f](https://github.com/qixing-jk/all-api-hub/commit/9434f1fae093735b67e1adc36ddfdfd75b405fdf))


### Bug Fixes

* **ui:** prevent unnecessary updates and notifications when values remain unchanged ([9328a9f](https://github.com/qixing-jk/all-api-hub/commit/9328a9f022143e478ef1d05d67b68d077adc587d))

## [1.14.0](https://github.com/qixing-jk/all-api-hub/compare/v1.13.0...v1.14.0) (2025-10-11)


### Features

* **account:** add tab activation & update listeners for auto-check ([e829502](https://github.com/qixing-jk/all-api-hub/commit/e829502b4f9d1b7cdd39e3d330ad594341c29841))
* **ui:** add text alignment and overflow handling ([f79ec94](https://github.com/qixing-jk/all-api-hub/commit/f79ec943f9adbbc00944603464bf9ca82e41d548))

## [1.13.0](https://github.com/qixing-jk/all-api-hub/compare/v1.12.1...v1.13.0) (2025-10-09)


### Features

* **api:** add createBaseRequest utility and enhance auth request creators ([0d391ff](https://github.com/qixing-jk/all-api-hub/commit/0d391ff45c2006e5a26d52fcf1beff4c8ac0dc99))
* **api:** add New API integration for token import ([860cea1](https://github.com/qixing-jk/all-api-hub/commit/860cea1b91ef6512b2b2c714fd607424195b8128))
* **api:** add upstream models fallback for new API service ([ebc9537](https://github.com/qixing-jk/all-api-hub/commit/ebc95370061d573986bd7edf0d6484646ac2cd82))
* **api:** add upstream models fetching functionality ([78fe703](https://github.com/qixing-jk/all-api-hub/commit/78fe703d1472a34847bf7c39dc7c554148511bbb))
* **api:** enhance error handling with response message ([36d7810](https://github.com/qixing-jk/all-api-hub/commit/36d7810a0b89bf34a1b116d7cea45f3993c76883))
* **api:** implement controlled form inputs with local state to prevent frequently saving input values ([98411df](https://github.com/qixing-jk/all-api-hub/commit/98411dfe88932e69aa6ec9d02dc92a483f80a91f))
* **api:** make userId optional with null default in auth requests ([02d81d9](https://github.com/qixing-jk/all-api-hub/commit/02d81d96d8c635705e84d0fabcb3a73deddfc434))
* **api:** support more account types in fetchAvailableModels ([8f30aaa](https://github.com/qixing-jk/all-api-hub/commit/8f30aaa5ae4c7b049b34936a6c08861e1299c58a))
* **NewApiSettings:** add toggle visibility for admin token input ([7a323d4](https://github.com/qixing-jk/all-api-hub/commit/7a323d47fdf5542075d521d3263d91f3b882ec50))
* **preferences:** add New API integration settings ([4471b60](https://github.com/qixing-jk/all-api-hub/commit/4471b6032e6db980d2cd4a462af1033c442b1605))
* **ui:** add password visibility toggle functionality ([122ea23](https://github.com/qixing-jk/all-api-hub/commit/122ea234622ba1dc9533671df2c997afec4f808a))
* **ui:** restructure token list item layout for better usability ([3ff3c6e](https://github.com/qixing-jk/all-api-hub/commit/3ff3c6e58fe49a32f6a8cf4fd1f3b30898a6cec1))
* **ui:** restructure token list item layout for better usability ([f2377bc](https://github.com/qixing-jk/all-api-hub/commit/f2377bc289981366a00def095fdaf52e43368015))

## [1.12.1](https://github.com/qixing-jk/all-api-hub/compare/v1.12.0...v1.12.1) (2025-10-09)


### Bug Fixes

* **preferences:** move default sort values to UserPreferencesContext ([00ba755](https://github.com/qixing-jk/all-api-hub/commit/00ba75557abef6988f5d1b95ce050d74100ed438))
* prevent rendering while preferences are loading ([a8ae1b0](https://github.com/qixing-jk/all-api-hub/commit/a8ae1b0c3dbad7a1d6f34b4690fff88ff75db26b))


### Performance Improvements

* **AccountDataContext:** remove redundant preferences loading check ([c362111](https://github.com/qixing-jk/all-api-hub/commit/c362111e6f432de90c16534076f5325f8b012b59))

## [1.12.0](https://github.com/qixing-jk/all-api-hub/compare/v1.11.0...v1.12.0) (2025-10-08)


### Features

* **account:** add health status priority to account sorting ([01a156c](https://github.com/qixing-jk/all-api-hub/commit/01a156cdeac6370a7cb295644bbe9278ab27900f))
* **account:** refactor health status to object with reason details ([e01232b](https://github.com/qixing-jk/all-api-hub/commit/e01232bde3b0bea77a597221e223f541380a393f))


### Bug Fixes

* **account:** move tooltip position to right for better visibility ([57934fe](https://github.com/qixing-jk/all-api-hub/commit/57934fe8012a3521b01e31c70110449b79a4a041))
* **account:** replace `health_status` with nested `health.status` object ([4efc8e0](https://github.com/qixing-jk/all-api-hub/commit/4efc8e047556afd954f4f569c360f0e02ca6d2dd))
* **changelog:** reorganize and complete changelog structure ([b1f0ebd](https://github.com/qixing-jk/all-api-hub/commit/b1f0ebdda24126bb57b38466015b78009b86d61e))

## [1.11.0](https://github.com/qixing-jk/all-api-hub/compare/v1.10.0...v1.11.0) (2025-10-08)


### Features

* **account:** enhance refresh functionality with detailed status tracking ([e0997c6](https://github.com/qixing-jk/all-api-hub/commit/e0997c664e8b6e199602860a4336c41f85886529))
* **account:** implement minimum refresh interval to prevent frequent requests ([b87d710](https://github.com/qixing-jk/all-api-hub/commit/b87d710d7a9873cd8984d513abae42c8cf8944a4))
* **account:** improve refresh logic and return updated account data ([b6a1f13](https://github.com/qixing-jk/all-api-hub/commit/b6a1f1324572ec2ee31946cb3e357b4041773976))
* **api:** add generic fetch utility and refactor OneHub service ([21b7e21](https://github.com/qixing-jk/all-api-hub/commit/21b7e21ecb9b380dee7a05fbcb3dfee37e80f6bb))
* **navigation:** update account manager URL to reflect icon functionality ([c2d885d](https://github.com/qixing-jk/all-api-hub/commit/c2d885d4382b0785a71ee549277828872a5569df))
* **ui:** add account management page header with icon and description ([854bc1b](https://github.com/qixing-jk/all-api-hub/commit/854bc1b2d6cdff956a7fe29e496df7ed388b146f))
* **ui:** adjust component borders and spacing for visual consistency ([c1fddfe](https://github.com/qixing-jk/all-api-hub/commit/c1fddfe8e721ab82eb5a4320931ee1c44a1bf53f))
* **ui:** adjust form layout and styling consistency ([748f493](https://github.com/qixing-jk/all-api-hub/commit/748f493aa218dc06dd79df4ebd7adaf5d102bffa))
* **ui:** adjust padding and spacing in BalanceSection and AccountDialog ([a8071ca](https://github.com/qixing-jk/all-api-hub/commit/a8071cae91bdb06912b0412672af79d73f759a9d))
* **ui:** remove horizontal spacing between account action buttons ([bb83579](https://github.com/qixing-jk/all-api-hub/commit/bb835792da8012fd0ad3bd64668c258118125323))
* **ui:** standardize typography and spacing across components ([b0c090f](https://github.com/qixing-jk/all-api-hub/commit/b0c090f65e4c4ecf2562bac60856e0ca93108ee2))


### Bug Fixes

* **AccountDialog:** correct conditional rendering of URL input options ([e84a243](https://github.com/qixing-jk/all-api-hub/commit/e84a243cb7e064f52779db82e36b9da4cd234fd6))
* **account:** prevent missing tab check on account data updates ([1499982](https://github.com/qixing-jk/all-api-hub/commit/1499982818cd63256fd9f2d00d1d514ccf243132))
* **url-input:** prevent current tab option when URL is auto-detected ([d6b61e2](https://github.com/qixing-jk/all-api-hub/commit/d6b61e29f6fdb3cf41399f0f2267ecc5002ad04a))

## [1.10.0](https://github.com/qixing-jk/all-api-hub/compare/v1.9.0...v1.10.0) (2025-10-07)


### Features

* **copy-key:** add Cherry Studio integration for API keys ([48765f7](https://github.com/qixing-jk/all-api-hub/commit/48765f7f75044e910d2351937e0ddcd03432b34c)), closes [#25](https://github.com/qixing-jk/all-api-hub/issues/25)


### Bug Fixes

* **account:** adjust exchange rate input step to 0.01 precision ([df94748](https://github.com/qixing-jk/all-api-hub/commit/df9474850f7835b4a563cae872e1cf78673b8354)), closes [#27](https://github.com/qixing-jk/all-api-hub/issues/27)
* **account:** restore auto-refresh on plugin open functionality ([e9d7113](https://github.com/qixing-jk/all-api-hub/commit/e9d7113c71ac72fd56b229dc82386cdde4d1798b))
* prevent infinite execution in account data loading ([eae4f6e](https://github.com/qixing-jk/all-api-hub/commit/eae4f6ec5d69b92808c5e4c682b212c15e5ca778))
* **types:** correct `siteType` property casing and remove duplicate field ([606a1be](https://github.com/qixing-jk/all-api-hub/commit/606a1be7a8806edd6a1927564c2462536860f937))

## [1.9.0](https://github.com/qixing-jk/all-api-hub/compare/v1.8.0...v1.9.0) (2025-10-04)


### Features

* add isNotEmptyArray utility and conditional ModelLimits rendering ([99fec91](https://github.com/qixing-jk/all-api-hub/commit/99fec919ca79b7f5acbdf86b3ffccf5ded3474b7))
* **api:** add fallback site detection from object's siteType property ([82937be](https://github.com/qixing-jk/all-api-hub/commit/82937be12238d7ab7423f5bb387e91c17c9e9f6a))
* **api:** add OneHub token management types and fetch functionality ([5aa92cb](https://github.com/qixing-jk/all-api-hub/commit/5aa92cb92afedd0371d93ee097ad6d724bd5d324))
* **api:** add user group data transformation and API integration ([d83fcde](https://github.com/qixing-jk/all-api-hub/commit/d83fcde0fc86d84f72e1f64977e055a619aa6278))
* **api:** implement one hub fetchAvailableModels ([5541961](https://github.com/qixing-jk/all-api-hub/commit/5541961d1283df7fda501a52b79d7f32e3abf3b7))
* **api:** refactor API request handling with modular functions ([7536a7a](https://github.com/qixing-jk/all-api-hub/commit/7536a7a7f552bf4de1074074fe2def1e59ef0167))
* replace inline account object with DisplaySiteData type ([9048f2a](https://github.com/qixing-jk/all-api-hub/commit/9048f2a16ef4aeca0a49040818c55db2c53d2ce7))
* **site:** add site-specific API usage paths and URL utilities ([e307f92](https://github.com/qixing-jk/all-api-hub/commit/e307f92be31ea5d3734ecefe5c85e1c021808d72))

## [1.8.0](https://github.com/qixing-jk/all-api-hub/compare/v1.7.1...v1.8.0) (2025-10-04)


### Features

* **account:** add site type support for account management ([e8ee5e9](https://github.com/qixing-jk/all-api-hub/commit/e8ee5e99f853154ac00c9c143c38c404c2ff6243))
* add site type detection and improve auto-detect site flow ([348a3ae](https://github.com/qixing-jk/all-api-hub/commit/348a3ae19de04dfef7c2935c6e7394557cc7aeec))
* add site type detection functionality ([f33529e](https://github.com/qixing-jk/all-api-hub/commit/f33529e34307cf38a3373aa4ae9cfc3884af1d00))
* **api:** refactor site override handling & implement oneHub pricing ([2be1dfe](https://github.com/qixing-jk/all-api-hub/commit/2be1dfe4cc6955c2e7bfb10b8bedae421b2b7d56))
* **model-pricing:** support complex per-call pricing structure ([f09f985](https://github.com/qixing-jk/all-api-hub/commit/f09f9853a94d10888ebcd3d2930dd6099b9de459))


### Bug Fixes

* **account:** include siteType in stored account data ([624cef4](https://github.com/qixing-jk/all-api-hub/commit/624cef48c2b93ea90d6965833f1804c47ab90775))
* **detectSiteType:** return title from fetch and use URL in getSiteType ([19ea199](https://github.com/qixing-jk/all-api-hub/commit/19ea19936b4b24b17cae855811071ee9faf08138))
* **siteType:** add word boundaries to regex patterns to prevent false matches ([0f0639f](https://github.com/qixing-jk/all-api-hub/commit/0f0639f7e6b4084b6d659e17c8c8bf1beec53c7e))

## [1.7.1](https://github.com/qixing-jk/all-api-hub/compare/v1.7.0...v1.7.1) (2025-10-03)


### Bug Fixes

* **api:** correct check-in support detection using site status ([572fb38](https://github.com/qixing-jk/all-api-hub/commit/572fb385ac92d9298b387e7a6763e6edc4afc505))

## [1.7.0](https://github.com/qixing-jk/all-api-hub/compare/v1.6.0...v1.7.0) (2025-10-03)


### Features

* add check-in support detection and toggle functionality ([645e3d6](https://github.com/qixing-jk/all-api-hub/commit/645e3d69a414a571bd3c5a9be7c765907419ce9c))
* **api:** add check-in status support for accounts ([e8048e8](https://github.com/qixing-jk/all-api-hub/commit/e8048e834e56f03df93b0209454c0502b869af2d))

## [1.6.0](https://github.com/qixing-jk/all-api-hub/compare/v1.5.0...v1.6.0) (2025-10-03)


### Features

* **account:** add notes field support for account management ([86be441](https://github.com/qixing-jk/all-api-hub/commit/86be44149e2a6cbd7b1396e072b1f3e091452ccc)), closes [#11](https://github.com/qixing-jk/all-api-hub/issues/11)
* **ui:** add user icon to site username display ([0ed4362](https://github.com/qixing-jk/all-api-hub/commit/0ed4362752e046aaae2f80f41154e5e2cb5404ed))

## [1.5.0](https://github.com/qixing-jk/all-api-hub/compare/v1.4.1...v1.5.0) (2025-10-02)


### Features

* add program name placeholder to WebDAV settings input ([d4f570f](https://github.com/qixing-jk/all-api-hub/commit/d4f570fadf69b52ebc2024de91e549d9dcf6a5b6))
* ensure consistent height ([668ff53](https://github.com/qixing-jk/all-api-hub/commit/668ff53e83370487528064205eda8804281af735))
* hide scrollbar while maintaining scroll functionality ([a4b98ea](https://github.com/qixing-jk/all-api-hub/commit/a4b98eadd8ea798f75d944b2a8e21afbd29f36c3))
* **ui:** adjust ControlPanel layout and spacing ([7164a88](https://github.com/qixing-jk/all-api-hub/commit/7164a888468310a69df91f0aea98b3c5da23aac9))
* **ui:** adjust item spacing and remove redundant wrapper ([a9e60e6](https://github.com/qixing-jk/all-api-hub/commit/a9e60e63c0536487d20b3d999e4969a66aced712))
* **ui:** align action button with form controls visually ([1e85f7a](https://github.com/qixing-jk/all-api-hub/commit/1e85f7adbdf9a3f1940610bb2cc749d74da51794))


### Performance Improvements

* **ModelList:** replace static render with Virtuoso for optimized list performance ([a7d4655](https://github.com/qixing-jk/all-api-hub/commit/a7d4655aa4c0c6ae26c9aea8dee0ff5d7aa20d68))

## [1.4.1](https://github.com/qixing-jk/all-api-hub/compare/v1.4.0...v1.4.1) (2025-10-02)


### Bug Fixes

* correct ModelDisplay props type and missing newline ([9316eca](https://github.com/qixing-jk/all-api-hub/commit/9316ecaa8ad0fa65b3b6b3f80e26260a5ad363a9))
* reset detected account state when no existing account found ([9e4c552](https://github.com/qixing-jk/all-api-hub/commit/9e4c5525c89fc3f846c57161e902c24b709f62ad))

## [1.4.0](https://github.com/qixing-jk/all-api-hub/compare/v1.3.1...v1.4.0) (2025-10-02)


### Features

* add copy model names functionality to control panel ([45326fb](https://github.com/qixing-jk/all-api-hub/commit/45326fbdb490fd4088a150a55a5093c8e86b3ab6))
* **model-list:** add state comments and set default values for visibility ([632deca](https://github.com/qixing-jk/all-api-hub/commit/632deca4759494a38ec60d3336e12c92c13c5685))
* **model:** add support for additional AI providers ([13ebd9a](https://github.com/qixing-jk/all-api-hub/commit/13ebd9a9013b592fe12941301cbbcbced06589dc))
* **ModelList:** sort providers in descending order by filtered count ([aa82688](https://github.com/qixing-jk/all-api-hub/commit/aa82688988afb00b8e5d35e8bce5187889e00345))
* **models:** add Baidu and Yi model providers ([aa204a2](https://github.com/qixing-jk/all-api-hub/commit/aa204a266bad314306c216fbbb1966e58f90a047))
* **models:** add DeepMind provider and update OpenAI patterns ([421e210](https://github.com/qixing-jk/all-api-hub/commit/421e21022499dcd99f740067c771c70aa60067b8))
* **ProviderTabs:** add horizontal scroll on wheel event ([41e142f](https://github.com/qixing-jk/all-api-hub/commit/41e142f82a13862c621faf59478708c14d51d26a))


### Bug Fixes

* add children prop to ProviderTabs for nested Tab.Panels rendering ([5a3b251](https://github.com/qixing-jk/all-api-hub/commit/5a3b25194aa4ea52a1c5f6e80bc687e0c42bf589))

## [1.3.1](https://github.com/qixing-jk/all-api-hub/compare/v1.3.0...v1.3.1) (2025-10-01)


### Bug Fixes

* **ci:** update release PR workflow config ([77d76c9](https://github.com/qixing-jk/all-api-hub/commit/77d76c9bd02db9b1e17fef5de654ee4a6a7b9672))

## [1.3.0](https://github.com/qixing-jk/all-api-hub/compare/v1.2.0...v1.3.0) (2025-10-01)


### Features

* add WebDAV backup and sync functionality ([c81faa8](https://github.com/qixing-jk/all-api-hub/commit/c81faa87244cabd22a499b3bfc6ed9d0408a93f5))


### Bug Fixes

* ensure WebDAV backup directory creation before file upload ([a338574](https://github.com/qixing-jk/all-api-hub/commit/a33857460da6281c073d8265e3177ac74046df80))

## [1.2.0](https://github.com/qixing-jk/all-api-hub/compare/v1.1.1...v1.2.0) (2025-10-01)


### Features

* **account:** update page title from "账户列表" to "账户管理" ([9b32d9b](https://github.com/qixing-jk/all-api-hub/commit/9b32d9bd062f879331bfb43e4f01642225fdbb27)), closes [#9](https://github.com/qixing-jk/all-api-hub/issues/9)
* add dialog helper for Firefox account warning ([12a3c1a](https://github.com/qixing-jk/all-api-hub/commit/12a3c1a52ec1a75ef21da34b613bfb6235fa6ab9))
* **options:** add AccountManagement page with full CRUD functionality ([feb1d85](https://github.com/qixing-jk/all-api-hub/commit/feb1d85e523aae7c6fa42e6c605545e5a9852d10))
* **popup:** replace custom dialog with direct function call ([1d22f41](https://github.com/qixing-jk/all-api-hub/commit/1d22f415ed70735bb5c25bbaa1ae4fe3be2e7717))


### Bug Fixes

* update `onViewKeys` prop to accept `siteId` instead of `site` object ([605a612](https://github.com/qixing-jk/all-api-hub/commit/605a61200d736c55bde3298a1374d890ef26f4e8))
* update onViewModels prop to accept siteId instead of site object ([1f6f734](https://github.com/qixing-jk/all-api-hub/commit/1f6f734469e5fdd1b40f32baf142e8573b71a170))

## [1.1.1](https://github.com/qixing-jk/all-api-hub/compare/v1.1.0...v1.1.1) (2025-09-09)


### Bug Fixes

* **account-operations:** handle missing system name and correct check ([32d8a46](https://github.com/qixing-jk/all-api-hub/commit/32d8a4694f37bbbe1dddfaa6bdd1f165643886fa))
* **account:** optimize site name retrieval with early return ([75fd551](https://github.com/qixing-jk/all-api-hub/commit/75fd5516a5f3c8d157efc969c2f7c283b8246807))

## [1.1.0](https://github.com/qixing-jk/all-api-hub/compare/v1.0.0...v1.1.0) (2025-09-08)


### Features

* **account:** add manual addition support with streamlined UI flow ([429b924](https://github.com/qixing-jk/all-api-hub/commit/429b924f11a78bafe87b63b3c3aaf01569e85020))

## [1.0.0](https://github.com/qixing-jk/all-api-hub/compare/v0.0.3...v1.0.0) (2025-09-08)


### Bug Fixes

* **account:** handle URL with port in fetchSiteStatus call ([f50ae36](https://github.com/qixing-jk/all-api-hub/commit/f50ae367729174d9db2e75b98f6b328ffdf9a4cc))
* **ci:** move Node.js setup after pnpm initialization ([f692d91](https://github.com/qixing-jk/all-api-hub/commit/f692d911b1ef677673890978f67d5fd06a4345bf))


### Features

* **account:** implement current site detection and highlight ([648e94c](https://github.com/qixing-jk/all-api-hub/commit/648e94c5bf690b01c259dc1ebcc2f3cc6095dfe6))
* **account:** prioritize site's own name over domain prefix for site naming ([b27a77b](https://github.com/qixing-jk/all-api-hub/commit/b27a77bc71aae484973489f9bbba38fa8e21e848))
* add Firefox browser detection and account addition warning ([713e304](https://github.com/qixing-jk/all-api-hub/commit/713e304a1044d8fbbe9c176747300fe1c4205319))
* add Firefox MV3 support with dev and build scripts ([de43f5c](https://github.com/qixing-jk/all-api-hub/commit/de43f5c099cfbb3e48bcf7f2661db82dc266a695))
* add Firefox WebExtension browser types support ([e5b6f79](https://github.com/qixing-jk/all-api-hub/commit/e5b6f795dee98669de8f22b7640003429f542ccd))
* add support for Super-API site type ([cb7527d](https://github.com/qixing-jk/all-api-hub/commit/cb7527d2b15a2c99bc39827fe3ae1d7590622428))
* **api:** add PaymentUSDRate field and fallback logic for price retrieval ([6059450](https://github.com/qixing-jk/all-api-hub/commit/6059450875dbe9735f7e156636f771038b5ddcb6))
* **api:** add VoAPI site type support ([7093d18](https://github.com/qixing-jk/all-api-hub/commit/7093d1896dec5fa51c905f7f5e3ae74f79a2fe10))
* **apiService.ts:** 支持Veloera，添加Veloera请求头项 ([5299d73](https://github.com/qixing-jk/all-api-hub/commit/5299d73c9d09f05f530272e1a6f549927a52ccc5))
* **content:** implement fallback to fetchUserInfo for done-hub and one-hub sites ([e709338](https://github.com/qixing-jk/all-api-hub/commit/e709338b331708917dd91ab8c93115d997e43eed))
* **popup:** add edit account functionality to AddAccountDialog ([b316213](https://github.com/qixing-jk/all-api-hub/commit/b316213ee086914670c7a408e5675da23d0d2694))
* **popup:** close window after opening sidebar action ([60972d7](https://github.com/qixing-jk/all-api-hub/commit/60972d7770e8aa9389b04d1ca86505d469b40b51))
* **sidebar:** Add the sidebar feature to replace the automatic site configuration feature of the pop-up window ([a9a7a61](https://github.com/qixing-jk/all-api-hub/commit/a9a7a619aaffb62522765484c1eb9c6057c01a3b)), closes [#10](https://github.com/qixing-jk/all-api-hub/issues/10)
* 支持 one-hub 和 done-hub 站点类型 ([#18](https://github.com/qixing-jk/all-api-hub/issues/18)) ([a8a2ac8](https://github.com/qixing-jk/all-api-hub/commit/a8a2ac83a3afc9196e2ea8d6f73e0458bf209d50))

## [0.0.3](https://github.com/qixing-jk/all-api-hub/compare/v0.0.2...v0.0.3) (2025-08-19)


### Bug Fixes

* neo 错别字更改为 new ([c24d2eb](https://github.com/qixing-jk/all-api-hub/commit/c24d2eb35d91c0e7be832497d64b51314176f47f))
* **tailwind:** exclude node_modules from content scan ([#12](https://github.com/qixing-jk/all-api-hub/issues/12)) ([0240db4](https://github.com/qixing-jk/all-api-hub/commit/0240db4592834fcc864f6e9bd8c2e9db00e260a5))
* 优化URL输入处理，自动提取协议和主机部分 ([d7fe2e2](https://github.com/qixing-jk/all-api-hub/commit/d7fe2e25bd8d721da4f0a569cffbf8ae9df17bde))
* 修复 CopyKeyDialog 兼容性问题并优化 UI 设计 ([8b8f1ad](https://github.com/qixing-jk/all-api-hub/commit/8b8f1adaf07a2fb02984534326dd0eee2995ca01))
* 修复API请求凭证处理问题 ([6e63839](https://github.com/qixing-jk/all-api-hub/commit/6e638393824162dcc5a1b1424e04a8d952f7fcc4))
* 修复Tooltip组件中ReactNode的类型导入错误 ([285a0c3](https://github.com/qixing-jk/all-api-hub/commit/285a0c30f2d2cf49165b4d8be971b8c7cb54e320))
* 修复Tooltip组件触发区域过大问题 ([b433e35](https://github.com/qixing-jk/all-api-hub/commit/b433e35ada807cba0126696c10a6657137664e98))
* 修复模块导入路径问题 ([5a9050f](https://github.com/qixing-jk/all-api-hub/commit/5a9050ffeaddef31a1c40e5b66fbe0ef323a7c50))
* 修复模型数据格式不兼容导致的崩溃问题 ([8ebdc25](https://github.com/qixing-jk/all-api-hub/commit/8ebdc25b4b433da9c3f0c693367605503af5c205))
* 修复自动识别功能中的 localStorage 访问问题 ([073838b](https://github.com/qixing-jk/all-api-hub/commit/073838bcbc27962e67a66ccc8325cafdd35bf031))
* 修复账号存储功能权限和调试问题 ([5a73cda](https://github.com/qixing-jk/all-api-hub/commit/5a73cda924ee2af5c4d86fd825a23fe7f12c4c6b))
* 修正API认证方式，区分cookie和Bearer token使用场景 ([69c086e](https://github.com/qixing-jk/all-api-hub/commit/69c086ef366725da27bae93adfdb838803ac5a19))
* 删除未使用的active_tab权限 ([5ff2146](https://github.com/qixing-jk/all-api-hub/commit/5ff21462e26435b1f088af9127ae5fb2002810f0))
* 将新添加的账号同步时间默认值设置为 0 ([7f490e1](https://github.com/qixing-jk/all-api-hub/commit/7f490e1b0728ff29190389c13bef1c49981f71a3))
* 将账号存储键名更改为site_accounts ([7ce4d68](https://github.com/qixing-jk/all-api-hub/commit/7ce4d6841b6e05cbfd574c767d90655c032fa3e3))
* 改进自动刷新功能的用户体验和默认配置 ([fc59651](https://github.com/qixing-jk/all-api-hub/commit/fc5965153913fcd0456675556c6bdbb43295ca52))
* 更新getEndpointTypesText函数以处理未定义的endpointTypes参数 ([cd7a183](https://github.com/qixing-jk/all-api-hub/commit/cd7a183bf3bf445c3a91c134f4348ed7a7b85338))
* 更新package.json中的描述信息 ([f3e775c](https://github.com/qixing-jk/all-api-hub/commit/f3e775ce852193691efdd3cf4dc415286e10517a))
* 添加分页逻辑处理大量日志数据 ([e679c9f](https://github.com/qixing-jk/all-api-hub/commit/e679c9fb6dccc9e43e15ed538fcb08be73554b74))


### Features

* UI优化与功能增强 ([9d6705d](https://github.com/qixing-jk/all-api-hub/commit/9d6705df11533e9d169a4e3fdb12ef6f23266b81))
* 为 AddAccountDialog 中的当前标签页 URL 提示添加浮现动画 ([dde9965](https://github.com/qixing-jk/all-api-hub/commit/dde996549da075449055ad4054ff77efc1339035))
* 为 CopyKeyDialog 添加默认折叠功能 ([0373226](https://github.com/qixing-jk/all-api-hub/commit/0373226c2ef1b55359680a96e3db6ee45cc7db62))
* 为popup页面添加数字滚动动画效果 ([a74b026](https://github.com/qixing-jk/all-api-hub/commit/a74b02693c22a59f64458ba565cf4ea25fd7327d))
* 为tooltip添加平滑动画过渡效果 ([ea72497](https://github.com/qixing-jk/all-api-hub/commit/ea72497003c3a7d645e605a5ff82ec6ae515f9a7))
* 为今日消耗金额添加减号前缀 ([492e871](https://github.com/qixing-jk/all-api-hub/commit/492e871df45ab7c891a644c6c4b87f0e99b39b52))
* 为删除账号对话框添加 toast 提示 ([1cd36e2](https://github.com/qixing-jk/all-api-hub/commit/1cd36e264e742351a393c7b065424e1ac1b9c140))
* 为账号信息添加 id 字段支持 ([69479c7](https://github.com/qixing-jk/all-api-hub/commit/69479c742a3b9b041d77fe2cc9cf66b2ed6a9b5d))
* 为账号列表添加 hover 触发的操作按钮组 ([d64718a](https://github.com/qixing-jk/all-api-hub/commit/d64718a3ccf762a32f39d7f42943b6c867b49448))
* 为账号列表添加可排序表头 ([b6b12f4](https://github.com/qixing-jk/all-api-hub/commit/b6b12f485e0070951919b01d12303adf0eae6bc3))
* 为账号列表添加复制密钥对话框功能 ([7d31f0a](https://github.com/qixing-jk/all-api-hub/commit/7d31f0a4a8b960701155b24757e1cd9373279a4e))
* 为账号刷新操作添加 toast 提示功能 ([d793169](https://github.com/qixing-jk/all-api-hub/commit/d79316985eaecf83ffa9848a4494a18c800f39c0))
* 为账号添加和编辑对话框添加 toast 提示 ([1f90753](https://github.com/qixing-jk/all-api-hub/commit/1f90753d951374868a3abf8cc4638d47f9e0e028))
* 为选项页面添加 toast 通知组件 ([bba8e47](https://github.com/qixing-jk/all-api-hub/commit/bba8e47ae6fabe8e45f5e2f00198d058ba36a88c))
* 优化充值比例编辑框，删除默认值，必须用户手动填写 ([ffbc09a](https://github.com/qixing-jk/all-api-hub/commit/ffbc09ab154f2f6bb9d771fafc7992017381563e))
* 优化删除dialog 提示词 ([2293482](https://github.com/qixing-jk/all-api-hub/commit/22934829f67b300b6f3f6a751bddcc9ca0b804e7))
* 优化整体滚动布局和修复TypeScript类型警告 ([372546b](https://github.com/qixing-jk/all-api-hub/commit/372546b78ff9fb298b3faf1ac4840e922fed337b))
* 优化添加账号对话框用户体验 ([ec945c3](https://github.com/qixing-jk/all-api-hub/commit/ec945c35613e0da9f0f72a0f393a114eb926e33c))
* 优化站点名称自动提取逻辑 ([2985d22](https://github.com/qixing-jk/all-api-hub/commit/2985d227c7219c65e62ae46bd3d96f5174c01436))
* 优化账号列表消耗金额显示样式 ([235ceca](https://github.com/qixing-jk/all-api-hub/commit/235ceca91f98ba550b4ded7e9cd52109795d362b))
* 优化账号识别流程，支持自动创建访问令牌 ([021c8f4](https://github.com/qixing-jk/all-api-hub/commit/021c8f432cd476c61c325cacf1a89918e40f5a02))
* 修改`令牌`字符为`密钥` ([4ff62b0](https://github.com/qixing-jk/all-api-hub/commit/4ff62b01cd99d37063a958eb385356648fef6f54))
* 修改token组tooltip展示文字为'提示'和'补全'并分行显示 ([b661c3c](https://github.com/qixing-jk/all-api-hub/commit/b661c3c915af8521d8d84415ead6fd292ace8e0c))
* 修改网站名称为链接可点击跳转 ([2185488](https://github.com/qixing-jk/all-api-hub/commit/218548821770f250be57451718edfd81537a30b2))
* 删除未使用的模拟数据文件 mockData.ts ([ff98ca3](https://github.com/qixing-jk/all-api-hub/commit/ff98ca3b6ea8ee4e233a2414e482c7a65bef28f9))
* 在ModelItem组件中新增可用分组和所有分组模式支持 ([d6c9d9d](https://github.com/qixing-jk/all-api-hub/commit/d6c9d9d87d7c9927c34a60033aea567333de394e))
* 在ModelItem组件中添加分组点击回调函数，并优化分组显示逻辑 ([87b5d26](https://github.com/qixing-jk/all-api-hub/commit/87b5d26bd6a51088fcb958d3fc5fd15e86226eb2))
* 在ModelList组件中添加分组选择逻辑 ([0f0a4bb](https://github.com/qixing-jk/all-api-hub/commit/0f0a4bbf8297d196e3c3140dafb1c411598a3d1d))
* 在标题下方添加 slogan ([8b2ba0f](https://github.com/qixing-jk/all-api-hub/commit/8b2ba0fd49201cdfecc6da5370278312c7e77b37))
* 在添加账号对话框中添加充值金额比例设置 ([4d7a29b](https://github.com/qixing-jk/all-api-hub/commit/4d7a29b94c96d922c4d80700a458ce6849d220c1))
* 完善自动刷新功能的前端界面和交互 ([b3287db](https://github.com/qixing-jk/all-api-hub/commit/b3287db1c05abfc1d48925f6848ef84335a2512f))
* 实现AccountList模型菜单跳转并自动选择账号 ([ae8a49d](https://github.com/qixing-jk/all-api-hub/commit/ae8a49d15f2a8e9fa88aae002faaf86cb8a20ee6))
* 实现popup页面真实数据展示并修正美元金额计算 ([76c263b](https://github.com/qixing-jk/all-api-hub/commit/76c263be81e4bd76b43dda8b05c323f7396d3694))
* 实现后台自动刷新服务 ([56b0e3d](https://github.com/qixing-jk/all-api-hub/commit/56b0e3db96638d1ef5160ab3108548a3d2ccbc7a))
* 实现完整的 options 设置页面系统 ([a6f258d](https://github.com/qixing-jk/all-api-hub/commit/a6f258dc2eda8128677bb5d0e72c665e508d5860))
* 实现完整的API密钥创建功能 ([020c223](https://github.com/qixing-jk/all-api-hub/commit/020c2235eb027a55fbbb6b7ffbe43fcb62932bc5))
* 实现完整的模型列表管理功能 ([7a0b8a3](https://github.com/qixing-jk/all-api-hub/commit/7a0b8a345555b6824fbac831ebe150beecf6be5c))
* 实现密钥编辑和删除功能 ([c7e3827](https://github.com/qixing-jk/all-api-hub/commit/c7e3827888534fbd2f1248806a45e91175c65d9e))
* 实现插件页面间URL路由和跳转功能 ([64f4e18](https://github.com/qixing-jk/all-api-hub/commit/64f4e1898fb7c6bff728f6feb945346ca022460b))
* 实现用户偏好设置持久化存储 ([07de877](https://github.com/qixing-jk/all-api-hub/commit/07de8779dbe9aaaec51ca84508accdc4a9ab7b18))
* 实现自动获取站点充值比例功能 ([41e48ba](https://github.com/qixing-jk/all-api-hub/commit/41e48bacdaa6e0706d0fbe5ff3666f62aa42b591))
* 实现行业标准的Tab滚动交互体验 ([4e2eb79](https://github.com/qixing-jk/all-api-hub/commit/4e2eb79043032dfd4917541201434ecc9f033225))
* 实现账号健康状态动态更新机制 ([588569d](https://github.com/qixing-jk/all-api-hub/commit/588569da7f764074c2414f78eb64fe6b05b4ba09))
* 实现账号删除功能和确认对话框 ([5ff1ff2](https://github.com/qixing-jk/all-api-hub/commit/5ff1ff249ccd31ab73b336f298559633d310df06))
* 实现账号存储服务系统 ([b7dcb9c](https://github.com/qixing-jk/all-api-hub/commit/b7dcb9cdd68612c7a648f96fc6bfcf17413d6259))
* 实现账号编辑功能和代码重构 ([af43ac3](https://github.com/qixing-jk/all-api-hub/commit/af43ac3d76f2e2e98bb45c7fa660dcffe8384116))
* 密钥复制时自动添加 sk- 前缀 ([4bfdd07](https://github.com/qixing-jk/all-api-hub/commit/4bfdd07070a28daf1d6e2efca60a1bc9cc117a84))
* 密钥管理页面要求手动选择账号后才能查看密钥 ([1704201](https://github.com/qixing-jk/all-api-hub/commit/1704201ae874abbbb768edd18afd614c9de42dd0))
* 封装Tooltip组件并优化UI交互 ([ae98fc7](https://github.com/qixing-jk/all-api-hub/commit/ae98fc7c6726a5cd0a7ba1e58658695d89f2832b))
* 将今日消耗总金额文本增加至5xl 大小 ([b28ae80](https://github.com/qixing-jk/all-api-hub/commit/b28ae80323d1e46c5664b5fd11ec87dc855d94e5))
* 将今日消耗标题重构为 Headless UI Tabs，支持今日消耗和总余额切换 ([cf8df3d](https://github.com/qixing-jk/all-api-hub/commit/cf8df3d15c524ac5041f0e626c086c363f43fd30))
* 扩展用户偏好设置支持自动刷新配置 ([8bc3b73](https://github.com/qixing-jk/all-api-hub/commit/8bc3b73848a4740cb2e8ea6713ad68085af577b2))
* 改进自动识别错误处理和用户体验 ([3f807ed](https://github.com/qixing-jk/all-api-hub/commit/3f807edf6d6fe3d2c32df31bb9389df0a8239471))
* 新增添加站点 dialog ([66a981b](https://github.com/qixing-jk/all-api-hub/commit/66a981b2a772e4aa02f97b6c3ec7e129cb0fcf43))
* 更改按钮名称和描述文字 ([589a1e4](https://github.com/qixing-jk/all-api-hub/commit/589a1e404cb1f2123d0ab3f5d04bdcd0fac854a4))
* 更改账号列表为空时的 UI 图标和文字提示 ([fbef754](https://github.com/qixing-jk/all-api-hub/commit/fbef75478d1d80e0e89888865937112df04d6afb))
* 更新关于页面和自动识别错误处理 ([924c5ea](https://github.com/qixing-jk/all-api-hub/commit/924c5ea93ffacc51c2afe590765f5a5080f952c8))
* 更新弹出层使用新的数据存储系统 ([14c0a98](https://github.com/qixing-jk/all-api-hub/commit/14c0a9892a6a40ba697a36289db40854a71dd06b))
* 更新账号管理按钮图标和文案 ([d32a61d](https://github.com/qixing-jk/all-api-hub/commit/d32a61dc3a7d90efdcd7f2b4bf8cd0a8369c3519))
* 添加@plasmohq/storage依赖 ([202cbc1](https://github.com/qixing-jk/all-api-hub/commit/202cbc124890acc0c41731f8eed3c79d79646a01))
* 添加刷新按钮和最后更新时间功能 ([3285ced](https://github.com/qixing-jk/all-api-hub/commit/3285cedcab2eae75b00b24efe3c66dece474121b))
* 添加复制 URL 的功能实现 ([50d3970](https://github.com/qixing-jk/all-api-hub/commit/50d39702afffc3926a7201df51ea718ae3c87db7))
* 添加新的AI模型厂商支持 ([72683e7](https://github.com/qixing-jk/all-api-hub/commit/72683e7e99f7655f232fcc265f3563ada0653457))
* 添加滚动条隐藏工具类 ([60fd8bd](https://github.com/qixing-jk/all-api-hub/commit/60fd8bd2fde987a6ac6824ad41417f110bed06a2))
* 添加现代前端技术栈和美观欢迎页面 ([5c9c1c4](https://github.com/qixing-jk/all-api-hub/commit/5c9c1c465d5b19700c726d010b4d2aa6fbedb6a1))
* 添加站点状态指示器 ([84befc0](https://github.com/qixing-jk/all-api-hub/commit/84befc0e4fd52b6914f13970d26b890cad9ab473))
* 添加符合新数据结构的模拟数据 ([cbdafde](https://github.com/qixing-jk/all-api-hub/commit/cbdafdea12e48c388bba540bb6b06cafafe7795b))
* 添加简洁价格格式化函数 ([6b562f6](https://github.com/qixing-jk/all-api-hub/commit/6b562f6dea9fd0041baafc2b376b64aeaf5da937))
* 添加自动打开窗口识别站点功能 ([2fe21bf](https://github.com/qixing-jk/all-api-hub/commit/2fe21bfbb9b560ecf4bd3aac57b329e79218aa34))
* 添加账号余额和今日使用情况自动获取功能 ([2abd6a3](https://github.com/qixing-jk/all-api-hub/commit/2abd6a3209ec550948f2249d24ce471115f6f1ac))
* 添加账号存储系统使用示例 ([f865d21](https://github.com/qixing-jk/all-api-hub/commit/f865d21a2fea876dca1d7067b917f31283442ef8))
* 添加账号存储系统数据类型定义 ([c339d54](https://github.com/qixing-jk/all-api-hub/commit/c339d54f2e3a2a070d1ee8657ee7d65fa776d4da))
* 网站地址输入框下方显示当前标签页选项 ([3a22403](https://github.com/qixing-jk/all-api-hub/commit/3a224032f3550e73f98b79b70babee37b0ea24b9))
* 设置默认按余额降序排序 ([4235bac](https://github.com/qixing-jk/all-api-hub/commit/4235bac7ec6294a0b9ca10a8c4acbec01c0b8e2e))
* 重构popup界面为API管理器样式 ([f5847cd](https://github.com/qixing-jk/all-api-hub/commit/f5847cd3eb6ce88459894cac0243d45f0d995e02))
* 重构账号列表按钮组，添加单账号刷新功能 ([cb03d20](https://github.com/qixing-jk/all-api-hub/commit/cb03d20a69d8a0cca6f60ccab84ccc7bae6c8efa))



## 0.0.1 (2025-07-21)
