# Rezoom for Chrome

[How to use Rezoom](extension/guide.html) covers provider setup, job matching, tailoring and referrals. Open **How to use** in the panel for Ollama commands filled in for your browser.

Compare your resume with a job posting, see which skills have supporting evidence, and review a tailored copy before downloading it. The side panel also drafts referral messages you can copy.

**Ollama is the default.** For ChatGPT, Claude or Grok, enter your own API key directly in the side panel. The extension stores your original resume in Chrome. It sends text to a cloud provider only after you connect that provider and start a match or tailoring request. Read the [privacy policy](PRIVACY.md).

## Install from source

You need Chrome 120 or later and Node.js 22.13 or later with npm. From the project directory, run

```sh
npm ci --ignore-scripts --omit=optional
npm run build
```

Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose the `extension` directory. Pin Rezoom and click its toolbar icon on a job posting. Open the provider menu in the top right of the panel to see the extension origin.

## Choose a provider

### Ollama

On macOS, quit the Ollama app before starting a terminal-managed instance. In Terminal, substitute the origin from the panel and leave this command running while using the extension.

```sh
OLLAMA_HOST=127.0.0.1:11434 OLLAMA_ORIGINS='chrome-extension://YOUR_ID' OLLAMA_NO_CLOUD=1 ollama serve
```

For the macOS menu bar app, use `launchctl setenv OLLAMA_ORIGINS 'chrome-extension://YOUR_ID'` and `launchctl setenv OLLAMA_NO_CLOUD 1`, then quit and relaunch Ollama to pick up those values. For other systems, set the same environment variables before restarting Ollama. See [Ollama's local configuration guide](https://docs.ollama.com/faq#how-can-i-allow-additional-web-origins-to-access-ollama).

The extension lists locally installed models. If the list is empty, pull a model, for example `ollama pull qwen3-vl:4b-instruct`, then refresh the model list.

### ChatGPT, Claude or Grok

After installing the extension, open the provider menu. Use a provider API account with billing and access to a text model that supports structured JSON output. API calls can incur charges. A chat subscription alone does not supply an API key.

| Panel option | Default model ID | API key | API |
| --- | --- | --- | --- |
| ChatGPT (OpenAI) | `gpt-5.4-mini` | [OpenAI](https://platform.openai.com/api-keys) | [Responses](https://developers.openai.com/api/docs/guides/structured-outputs) |
| Claude (Anthropic) | `claude-haiku-5-5` | [Anthropic](https://platform.claude.com/) | [Messages](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) |
| Grok | `grok-4.7` | [Grok](https://console.x.ai/) | [Responses](https://docs.grok.com/developers/model-capabilities/text/structured-outputs) |

1. Choose your provider, keep the default model ID or enter another supported model, and paste the provider API key.
2. Review the data-sharing notice, click **Allow and connect**, and approve Chrome’s request for that provider’s domain. The first match checks the key and model access. Connecting alone makes no API calls.
3. Select **Disconnect and forget key** to remove the key and revoke access. Switching providers also clears the previous key. Restarting Chrome clears the key, so reconnect for the next session.

Direct browser access exposes credentials to the extension. Use a dedicated key with limited permissions and spending limits where available. [OpenAI recommends server-side keys](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety), and [Anthropic disables browser access by default in its SDK](https://github.com/anthropics/anthropic-sdk-typescript). Rezoom uses direct HTTPS requests with your own key. Chrome holds the key in session memory.

## Use

1. Open a job posting and click the toolbar icon on that tab. For a page with several postings or excessive surrounding text, select the job description on the page first.
2. Choose **Upload a resume** and select a file. Click its name to preview the original in a new tab, or click the pencil to replace it.
3. Click **Check match**. Every verdict shows the job skills the model found. Green means the resume contains evidence for the skill. Red means the model found insufficient evidence. Open **Other requirements** to see items such as minimum experience or education when the posting lists them.
4. If a missing skill reflects experience you have, use **Add relevant experience** to describe where you used it. Click **Generate resume**, then review the applied edits and the tailored resume's verdict. The extension checks the exported text against the same job requirements. Click the download icon and choose an export format. Matching and generation show estimated time remaining, adjusted using recent runs for the selected model.

Matching uses one model request, plus a local model check for Ollama. The extension checks the returned requirements against the posting and looks for evidence in your resume. Technologies listed as explicit alternatives are shown individually and count as a single requirement. **Exact Match** means all extracted requirements and preferred items have evidence. **Matches** means at least 60% of required items have evidence, or at least 60% of all items if the posting specifies none as required. **Does not match** means coverage falls below that threshold.

| Upload format | Match | Tailor and download |
| --- | --- | --- |
| Word `.docx` | Yes | Word, PDF, or plain text. Word output preserves the template. |
| UTF-8 plain text `.txt` | Yes | PDF or plain text. Plain text retains line breaks and spacing outside edits. |
| Text-based `.pdf` | Yes | PDF or plain text. The default preserves the template and page count for supported Google Docs and Skia layouts. |

Generation uses evidence from the resume and any experience you provide. The original PDF layout uses the embedded font and can move adjacent text into spare space at the end of the same line. The extension tries shorter wording when edits fail to fit.

The tailored match percentage counts the required items covered by the exported resume. If the posting lists only preferred items, the percentage uses those instead. Alternatives such as Node.js or Go count as one item. The score is green at 80% or higher, yellow above 60% and below 80%, and red at 60% or lower.

Choose 1, 2 or 3 PDF pages. Longer PDFs default to 3 pages. Choosing a different number of PDF pages reflows the extracted text into a searchable layout using the first page’s dimensions. Fonts, links and styling may change. If the requested count would require cutting text or shrinking it too far, choose another count. For unsupported layouts, you can also upload the editable Word source.

If there are no applicable edits, the panel explains why and leaves the tailored download disabled. Word may reflow lines if the wording changes. Scanned PDFs need a text copy. PDF exports made from Word or text use a new searchable layout with standard PDF fonts. For those exports, choose plain text or Word if a character cannot be encoded. On sites that load the description inside an embedded frame, open the posting itself in a tab.

Use the trash icon to delete the saved resume. Referral drafts use templates in the panel. Review the drafts and send them yourself.

## Development and release

- `npm test` runs matching, editing and provider tests with synthetic data and simulated API responses.
- `npm run package` rebuilds dependencies and writes the Chrome Web Store ZIP to `dist/`. The archive includes only the extension, runtime libraries and license notices.
- [Publishing guide](PUBLISHING.md) includes the store listing, privacy disclosures and reviewer instructions.
- [MIT license](LICENSE) covers the project code. Runtime dependencies retain their own licenses. The build copies their notices to `extension/vendor/`. It restricts JSZip’s bundled callback helper to functions and uses system fonts and bundled PDF character maps. The project includes no model weights or sample resumes.
