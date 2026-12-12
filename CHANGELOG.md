# [1.4.0](https://github.com/runningrandall/squadlogic/compare/v1.3.0...v1.4.0) (2026-12-12)


### Features

* **league-rulesets:** add configurable league rulesets, presets, and eligibility (Plan-017) ([559f123](https://github.com/runningrandall/squadlogic/commit/559f12330df4b74d6c7044f5568417ec32bdb760))

# [1.3.0](https://github.com/runningrandall/squadlogic/compare/v1.2.0...v1.3.0) (2026-12-12)


### Features

* **petitions:** add group & category petitions workflow with evidence (Plan-014) ([#30](https://github.com/runningrandall/squadlogic/issues/30)) ([4e328e9](https://github.com/runningrandall/squadlogic/commit/4e328e906f3f2e70047908f848c26bbf7aa84604))
* **practice-plans:** add NICA practice library, streaks, and turnout forecasting ([#31](https://github.com/runningrandall/squadlogic/issues/31)) ([e4b300a](https://github.com/runningrandall/squadlogic/commit/e4b300ab3509cb06d967d07b9d919cc283bbc332))
* **race-results:** add season race tracking, offline lap tapper, and PMC correlation ([#32](https://github.com/runningrandall/squadlogic/issues/32)) ([4d4aee4](https://github.com/runningrandall/squadlogic/commit/4d4aee4479b3aa8d08292c8042ce6ddd612ce0ab))

# [1.2.0](https://github.com/runningrandall/squadlogic/compare/v1.1.0...v1.2.0) (2026-12-11)


### Features

* **branding:** add white-label team branding, themed outputs, and public /t/[slug] hub ([#27](https://github.com/runningrandall/squadlogic/issues/27)) ([41cb861](https://github.com/runningrandall/squadlogic/commit/41cb861a4a11405e204427a1a47470003e879df3))
* **integrations:** add unified Teams, Slack, and SES urgent email hub (Plan-011) ([#28](https://github.com/runningrandall/squadlogic/issues/28)) ([b5dde85](https://github.com/runningrandall/squadlogic/commit/b5dde850ebcf92ab44c1f2393bfc5a18046608cb))
* **onboarding:** add guided 5-minute new team setup checklist (Plan-013) ([#26](https://github.com/runningrandall/squadlogic/issues/26)) ([06eb105](https://github.com/runningrandall/squadlogic/commit/06eb1054434220d35a472c248898e3c346e096fb))

# [1.1.0](https://github.com/runningrandall/squadlogic/compare/v1.0.0...v1.1.0) (2026-12-11)


### Bug Fixes

* **infra:** allow X-User-Email header in API Gateway CORS preflight ([#21](https://github.com/runningrandall/squadlogic/issues/21)) ([4fb979e](https://github.com/runningrandall/squadlogic/commit/4fb979e1a706f28b2a3e671f0a6acb5b4ad6fab4))


### Features

* **auth:** seamless Google OAuth login, account linking, and team onboarding ([#19](https://github.com/runningrandall/squadlogic/issues/19)) ([843ebbd](https://github.com/runningrandall/squadlogic/commit/843ebbdf4ff79bb3b98451f4d07cad22ac8a19ec))
* **infra:** add CloudWatch alarms, ops dashboard, and TX bus-factor drill runbook ([#22](https://github.com/runningrandall/squadlogic/issues/22)) ([287bb04](https://github.com/runningrandall/squadlogic/commit/287bb044da705a1ebe0519cbf0d35810e0620114))
* **pwa:** harden offline trailhead PWA, add icons, tests, and Lehi MTB pilot runbook ([#25](https://github.com/runningrandall/squadlogic/issues/25)) ([b97b8d0](https://github.com/runningrandall/squadlogic/commit/b97b8d051560c4e609a12e0257a5af9533cc8b52))
* **scheduler:** add EventBridge Scheduler for daily Strava sync and Friday coaches brief ([#24](https://github.com/runningrandall/squadlogic/issues/24)) ([8aed785](https://github.com/runningrandall/squadlogic/commit/8aed78511b21ecd92c51b2dd3de3c5e87074ac7b))

# 1.0.0 (2026-12-03)


### Bug Fixes

* **auth:** fall back to header and ID token for organizationId ([3333482](https://github.com/runningrandall/squadlogic/commit/33334825f3fea56db4eecf2e12932c7cdc46336e))
* **backend:** add error handling to Lambda init, set NODE_ENV=production ([35b9121](https://github.com/runningrandall/squadlogic/commit/35b912188c3e658dbc989bca8d3a915fd7bcc59b))
* **backend:** lazy-import googleapis and pdfkit to fix Lambda cold start ([#3](https://github.com/runningrandall/squadlogic/issues/3)) ([53a82f9](https://github.com/runningrandall/squadlogic/commit/53a82f93528f06677d5624ae075fb57043c53dfc)), closes [#N_](https://github.com/runningrandall/squadlogic/issues/N_)
* **backend:** remove app.ready() before awsLambdaFastify ([f02a116](https://github.com/runningrandall/squadlogic/commit/f02a1165926d369140861515cbaea873b6501d8a))
* **backend:** resolve TypeScript build errors in parser and adapter ([2bea2a3](https://github.com/runningrandall/squadlogic/commit/2bea2a34a2f482a6865dcc7eacd557f91f8a8770))
* **ci:** disable husky hooks during semantic-release job ([#17](https://github.com/runningrandall/squadlogic/issues/17)) ([#18](https://github.com/runningrandall/squadlogic/issues/18)) ([8c40527](https://github.com/runningrandall/squadlogic/commit/8c4052748943cb90cf4ed13551d7788d2503fc98))
* **ci:** revert to standalone output, fix S3 upload paths ([b96abb3](https://github.com/runningrandall/squadlogic/commit/b96abb3f525139b792a950a9e9fe86f3c7449332))
* **ci:** use npx cdk directly to avoid pnpm arg parsing issues ([236ff46](https://github.com/runningrandall/squadlogic/commit/236ff46afa6dedb368ed0b65b5970e27e36e284f))
* **frontend:** add debug logging to Lambda handler for init errors ([bc353de](https://github.com/runningrandall/squadlogic/commit/bc353ded2c786479e2391f164b4ac265ac810dc9))
* **frontend:** allow test script to pass with no test files ([a794525](https://github.com/runningrandall/squadlogic/commit/a794525ec7766348f34a678d622a611677a355e2))
* **frontend:** destructure { items } from list API responses ([fc94079](https://github.com/runningrandall/squadlogic/commit/fc9407999d55a9a8c6a1b549c95b90c8e88528bd))
* **frontend:** fix Lambda handler ESM/CJS compatibility ([e3580e3](https://github.com/runningrandall/squadlogic/commit/e3580e39aaa9e44aa84e8209d100bcce10f54637))
* **frontend:** fix memberType field mapping and squad member name display ([65fa357](https://github.com/runningrandall/squadlogic/commit/65fa3579d816b55367292d28c65dc40e771c00f6))
* **frontend:** handle 'already signed in' on login page ([8f92208](https://github.com/runningrandall/squadlogic/commit/8f92208f3ab641b9de40eaecb67c883b4e8b3a77))
* **frontend:** handle gzip content-encoding in Lambda proxy ([6403b0b](https://github.com/runningrandall/squadlogic/commit/6403b0be314dee93259fbcc2946019bd3d6855bb))
* **frontend:** include @swc/helpers in standalone build ([60a33b1](https://github.com/runningrandall/squadlogic/commit/60a33b12d5b350fb97f96ed9d4d7ab49bad41ee5))
* **frontend:** include all Next.js peer deps in standalone trace ([288fe67](https://github.com/runningrandall/squadlogic/commit/288fe676fd99be323f765f560b8de4149bb7d226))
* **frontend:** include styled-jsx in standalone build ([b5ffc86](https://github.com/runningrandall/squadlogic/commit/b5ffc860386c4509288bf3ddae91f9ddc112d9b0))
* **frontend:** route reconciliation for detail pages, team dropdowns on create forms ([13afad0](https://github.com/runningrandall/squadlogic/commit/13afad049115f503b5685e58764cec831b052c4f))
* **frontend:** skip auth check during SSR to prevent redirect loop ([38cc455](https://github.com/runningrandall/squadlogic/commit/38cc4551040a383a8cf8b1913f1b7fee9d12bdb5))
* **frontend:** static export with server/client component split ([7eb11dc](https://github.com/runningrandall/squadlogic/commit/7eb11dc614a3374aacf96e7fb2c33ed5d2065836))
* **frontend:** team dropdown, squad athlete selector, filter existing members ([4145d90](https://github.com/runningrandall/squadlogic/commit/4145d90ba640f329ba48a6d8d9d405ba5b7a22be))
* **frontend:** use static export for S3/CloudFront hosting ([d7cb0ec](https://github.com/runningrandall/squadlogic/commit/d7cb0ecff2b980cae3f32a35fb2952623d33af8a))
* **infra,frontend:** fix Pre Token Generation V2 trigger and orgId fallbacks ([6d78e89](https://github.com/runningrandall/squadlogic/commit/6d78e8986a12248a5e26e5a8271d37e8ae6e68ce))
* **infra:** add organizationId attribute to Role and Organization Cedar entity types ([91b8817](https://github.com/runningrandall/squadlogic/commit/91b8817d6aae6b38433768ad1b235590729a91ce))
* **infra:** add teamId to all Cedar entity types for strict policy validation ([cf01a84](https://github.com/runningrandall/squadlogic/commit/cf01a84c0a83d10aae8cb31c4510b2b6cff03987))
* **infra:** add tsx as devDependency for CDK synth ([df4e77c](https://github.com/runningrandall/squadlogic/commit/df4e77ca46bcdca7eeb3f951947066b9d4db65bb))
* **infra:** align test assertions with actual CDK resource names ([44f437d](https://github.com/runningrandall/squadlogic/commit/44f437d6159fac242445d7796d7f693719f62bb8))
* **infra:** keep original construct IDs to avoid CloudFormation resource conflicts ([5b9fb57](https://github.com/runningrandall/squadlogic/commit/5b9fb57a9a85aa1e5271b8bc732f8073cd87ad2b))
* **infra:** make all Cedar schema attributes required for strict validation ([af7341c](https://github.com/runningrandall/squadlogic/commit/af7341cdc0caaa1e110f589db1ea285433e325c7))
* **infra:** replace __dirname with path.resolve for ESM compatibility ([c6bb987](https://github.com/runningrandall/squadlogic/commit/c6bb987a1ac94d4f2047347b67600a31e1d451fe))
* **infra:** replace __dirname with path.resolve in frontend-stack ([a43977f](https://github.com/runningrandall/squadlogic/commit/a43977f7f986fd27a5ab2e685297f106e4d7787e))
* **infra:** replace Lambda Web Adapter with custom proxy handler ([7baa6fb](https://github.com/runningrandall/squadlogic/commit/7baa6fb9476f56c46952a8ce2779d36cb0666bdf))
* use hoisted node-linker for Next.js standalone compatibility ([bec4a99](https://github.com/runningrandall/squadlogic/commit/bec4a99e5671244514ec1bef42f4b68fc5fd1e8e))


### Features

* **all:** first commit ([73d2020](https://github.com/runningrandall/squadlogic/commit/73d2020d04a5950d5de54a06d288a4aa4940dd8b))
* athlete training dashboard, 365d Strava backfill, and athlete-driven goals (Plan-009 & Plan-010) ([#16](https://github.com/runningrandall/squadlogic/issues/16)) ([26baab3](https://github.com/runningrandall/squadlogic/commit/26baab344799d171d76e3b5afdac78378ab6df6a))
* challenge enhancements - route URLs, coach access, stats dashboard ([ddd9754](https://github.com/runningrandall/squadlogic/commit/ddd975408e9026583c5228606c11311a7b264401))
* **ci:** add semantic release, husky hooks, env setup, and CI/CD pipeline improvements ([abdc56e](https://github.com/runningrandall/squadlogic/commit/abdc56e7cf77fbc74c1bc0c831f1eb4a483550f1))
* dashboard UX improvements, bug fixes, edit pages, squad aliases ([f1e030d](https://github.com/runningrandall/squadlogic/commit/f1e030d916356fa3283772f4e2fbf19b1da4aa71))
* **frontend,infra:** fix SPA routing, dashboard data, squads rename, roster dropdown ([a818fd3](https://github.com/runningrandall/squadlogic/commit/a818fd329c84b4305537270acd894dd8cf1df1d7))
* **frontend,infra:** switch from static export to SSR via Lambda ([f5c41b7](https://github.com/runningrandall/squadlogic/commit/f5c41b7f25238d102d315bf6f86644d1906e2229))
* **frontend:** add Race Day schedule and branding UI pages ([1adb40f](https://github.com/runningrandall/squadlogic/commit/1adb40f9a794578d8101953f2c929f8a62f6e051))
* **frontend:** wire Google Sheets export and polish race day UI ([59825e0](https://github.com/runningrandall/squadlogic/commit/59825e026938445489c6f2d8f87535939ea02fcf))
* **infra:** add API Gateway HTTP API + Lambda for Fastify backend ([8e823d2](https://github.com/runningrandall/squadlogic/commit/8e823d27fe0e1d2cb8a1c408148b3876d843bee4))
* **infra:** add custom domains for API Gateway and CloudFront ([e887d48](https://github.com/runningrandall/squadlogic/commit/e887d4895b5c125f964af81ed2002dc1f37cab03))
* **infra:** add S3 logo bucket, WAF rate limiting, and Google API secret ([bd3d2c7](https://github.com/runningrandall/squadlogic/commit/bd3d2c7960a765c68b0464e2e964f26ea322783b))
* mark challenges as completed from squad view ([cd0ff85](https://github.com/runningrandall/squadlogic/commit/cd0ff85a970f31cb28680d7209dade61de8195e6))
* **race-day:** add Race Day Wave Schedule backend, spec, and plan ([1359922](https://github.com/runningrandall/squadlogic/commit/1359922e6e5bec757713635e4a4d23d43791cd10))
* **race-day:** wire schedule endpoint, S3 logo upload, and frontend integration ([2d7af53](https://github.com/runningrandall/squadlogic/commit/2d7af53e2036e72def8ea024ad063099a81a5a26))
* show full challenge descriptions in squad view, team coaches page ([78ff38c](https://github.com/runningrandall/squadlogic/commit/78ff38c809e0b27897fa916b67c89f8f750280c6))
