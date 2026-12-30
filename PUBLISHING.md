# Publishing Rezoom

## GitHub

Use a new public repository for the reviewed source. The project uses MIT for its own code and includes third-party notices in the generated extension. The source tree excludes installed dependencies, built vendor files, archives, local credentials and resume files through `.gitignore`.

Before committing, inspect `git status --short --untracked-files=all` and the staged diff. Confirm the license attribution, check that you have rights to distribute the icons, and use a support address you monitor. Push the source to your GitHub repository and tag the reviewed version. Attach the ZIP to a GitHub release if you want a ready-to-load build.

## Build and verify

From a clean checkout with Node.js 22.13+ and npm, run

```sh
npm ci --ignore-scripts --omit=optional
npm test
npm audit --omit=dev
npm run package
```

The upload is `dist/rezoom-1.5.1.zip`. Its root contains `manifest.json`. The in-panel guide is included. Tests, repository documentation and store artwork stay outside the ZIP. Increment the versions in `extension/manifest.json` and `package.json` together and regenerate the lockfile for each release.

Test a synthetic resume against a public job description before submission. For each cloud option, use an API key with access to the chosen model. Check the verdict, review a tailored copy, download it, and confirm that disconnecting disables cloud requests. Verify the new extension origin after installing from the store.

## Chrome Web Store

Register in the [developer dashboard](https://chrome.google.com/webstore/devconsole), complete account verification and upload the ZIP. Use the original 128px icon from `extension/icons/icon128.png`. The `store/` folder contains two 1280×800 screenshots using a fictional posting and resume, plus a 440×280 promotional tile. The tailoring screenshot uses simulated cloud output. Use the public repository as the homepage and support destination. Link the publicly accessible [privacy policy](PRIVACY.md) on the dashboard's Privacy tab. Check each link in a signed-out browser.

### Listing copy

**Rezoom**

Compare a resume with a job posting in Chrome’s side panel. See matched and missing skills, review supporting lines from your resume, and download a tailored copy. Draft a referral message and copy it when you’re ready.

Upload a text-based PDF, Word document or plain text file. Open a job posting and click the toolbar icon. Select the description first if the page contains several jobs.

Use a downloaded Ollama model for local processing. To use ChatGPT, Claude or Grok, enter your own API key directly in the side panel. Cloud matching and tailoring send resume and job text to the chosen provider. API charges may apply.

PDF tailoring supports compatible Google Docs and Skia layouts. Use a Word source when the text cannot be edited in place. Review suggested wording and the skill checklist before using the result.

### Privacy tab

**Single purpose** — Help applicants evaluate and tailor their resume for a job posting and prepare a related referral message.

| Permission | Reason |
| --- | --- |
| `activeTab` | Read the job posting on the tab where the applicant clicked the toolbar icon. |
| `scripting` | Run the bundled text extractor on demand to capture selected text or the job description. |
| `sidePanel` | Display the resume, job assessment and editing controls beside the posting. |
| `storage` | Store local preferences and timings, plus the provider API key in session storage. |
| `http://127.0.0.1/*` | Reach Ollama. Chrome host patterns omit ports. The content security policy limits loopback connections to port 11434. |
| Optional `https://api.openai.com/*`, `https://api.anthropic.com/*`, `https://api.grok.com/*` | Send requested matching or tailoring text to the chosen API. The extension asks for the selected domain when connecting. |

Review the dashboard data categories against the actual workflows. Disclose personally identifiable information, website content, the active job page URL and authentication information for the provider API key. Resume or posting text may contain other sensitive information. The extension sends text to a selected provider only for requested features. The browser executes packaged code and receives model output as data.

### Reviewer instructions

Install Ollama, download a local model such as `qwen3-vl:4b-instruct`, and allow the installed extension origin shown in the panel. Follow the [setup instructions](README.md#ollama). A local match needs no account. Use a short text file with sample work experience and a job posting that lists the same technology. Select **Check match** and review the evidence. Use the referral form to generate a draft locally.

For cloud review, choose a provider, enter a reviewer-controlled API key and approve the domain permission. Connecting makes no model call. The first match checks API access. Never put personal credentials in reviewer notes or the uploaded archive.

Check the [store preparation guide](https://developer.chrome.com/docs/webstore/prepare), [image requirements](https://developer.chrome.com/docs/webstore/images), [privacy dashboard](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) and [program policies](https://developer.chrome.com/docs/webstore/program-policies/policies) before submitting for review.
