# Rezoom privacy policy

Effective December 30, 2026

Rezoom helps you compare your resume with a job posting, tailor a copy, and draft a referral message. The developer operates no account service, analytics service or central resume database. The extension does not sell personal data or use it for advertising.

## Information handled on your device

- **Resume.** Chrome stores your uploaded file, extracted text and a revision ID in the extension’s IndexedDB database. These can include your name, contact details, work history, education and other information in your document. Replacing a file overwrites the saved resume. Use the trash icon to delete it, or uninstall the extension to clear its storage.
- **Job page.** When you request a match, tailoring or job details for a referral, the extension reads the active tab. It uses selected text, job metadata, a job description or visible page text. The capture can include surrounding text. The page title, company, URL, tab ID and match results are used in the panel. The extension does not record a browsing history.
- **Drafts.** Extra experience, referral fields and generated edits are held in the open panel. Referral messages use local templates. When you copy a message or download a document, the clipboard or downloaded file is managed by your device. Delete those copies separately.
- **Settings.** Chrome stores provider and local model preferences and estimated processing times locally. The selected provider’s API key is kept in Chrome’s in-memory session storage. Disconnecting, switching providers, disabling or reloading the extension, updating it or restarting Chrome clears the key. Chrome may retain the site permission across restarts.

## Model processing

**Ollama** is the default. The extension sends text to Ollama at `127.0.0.1:11434`. Use downloaded model weights and disable Ollama cloud features to keep processing local.

**Cloud providers** require your explicit approval in the panel and permission for the selected provider’s API domain. Check match and Generate resume send text directly to that provider over HTTPS.

- Matching can include the job description and numbered resume lines. The extension filters some contact lines, but personal details can remain.
- Tailoring can include the job description, resume text blocks, skill evidence, proposed edits and extra experience you enter. These blocks can include contact details.
- The extension does not send original files, page URLs as separate fields, or referral form entries to a model. Text in the resume or posting may itself contain links.

The extension sends your API key in the authentication header only to the selected provider. The extension does not put the key in prompts, local or synced storage, or logs. The provider also receives standard network metadata such as your IP address. OpenAI and Grok requests set `store: false`. The provider’s own retention, processing and deletion rules apply. See [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data), [Anthropic API data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention) and [Grok API security](https://docs.grok.com/developers/faq/security).

Disconnect or switch to Ollama to stop new cloud requests. Deleting a local resume cannot delete data already sent to an API provider. Ask the relevant provider about deletion of data it holds.

## Limited Use and contact

Rezoom’s use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements. The extension uses the data for the job application features described above.

For privacy questions, contact the developer using the support contact on the Chrome Web Store listing. Please keep resumes and API keys out of public issue reports.
