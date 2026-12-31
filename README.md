<p align="center" title="Code Web Chat">
   <picture>
      <source srcset="https://github.com/CodeWebChat/CWC/raw/HEAD/media/readme-heading-dark.svg" media="(prefers-color-scheme: dark)">
      <source srcset="https://github.com/CodeWebChat/CWC/raw/HEAD/media/readme-heading-light.svg" media="(prefers-color-scheme: light)">
      <img alt="Logo" width="680" src="https://github.com/CodeWebChat/CWC/raw/HEAD/media/readme-heading-light.svg">
   </picture>
</p>

<p align="center"><strong>Blazing fast coder</strong></p>

<p align="center">CWC lets you <strong>autofill chatbots</strong>, <strong>send API requests</strong>, or <strong>invoke CLIs</strong> with <a href="#markdown-prompts">markdown prompts</a> and seamlessly integrate responses for common use cases <strong>in VS Code</strong>. It's free and privacy-first.</p>

<p align="center"><img src="https://github.com/CodeWebChat/CWC/raw/HEAD/media/screenshot-1.png"></p>

## Quick start

Get started coding with CWC in VS Code, VSCodium, Grok Build, etc. by running the installation script. It builds the extension locally from this public repository, protecting against compromised pre-built packages.

**macOS/Linux/WSL**

```
curl -fsSL https://github.com/CodeWebChat/CWC/raw/refs/heads/main/install.sh | bash
```

<a href="https://github.com/CodeWebChat/CWC/blob/main/install.sh">View install script</a>

**Windows**

```
powershell -c "irm https://github.com/CodeWebChat/CWC/raw/refs/heads/main/install.ps1 | iex"
```

<a href="https://github.com/CodeWebChat/CWC/blob/main/install.ps1">View install script</a>

## Privacy

No code, prompts, or usage data are collected.

## About

> [!TIP]
>
> Click ▶ to expand.

<details>
<summary><strong>100% free</strong></summary>

CWC works with your own chatbot accounts, API keys, and CLI tools.

</details>

<details>
<summary><strong>Auto Context</strong></summary>

[Agentic Search](#-agentic-search) selects relevant files via headless CLI invocation.

</details>

<details>
<summary><strong>Fast responses</strong></summary>

Selected files are sent alongside task instructions so the model has everything it needs from the start.

</details>

<details>
<summary><strong>Prompt caching</strong></summary>

Attached files ordered with the most recently modified ones last, followed by task instructions at the end.

</details>

<details>
<summary><strong>Zero context bloat</strong></summary>

When refining instructions, old ones are not dragged in a session, avoiding long thinking times and lower accuracy.

</details>

<details>
<summary><strong>Effective steering</strong></summary>

Selecting reference files guides the model to predictable outputs without unnecessary back-and-forths.

</details>

## Markdown Prompts

### 📄 Agentic Search

_Let your favorite agentic harness find relevant files._

<details>
<summary><strong>CLI</strong></summary>

```
# Task

In the project, find the complete set of primary and structural files relevant to the query.

# Output formatting

Output strictly as a bulleted list of file paths without explanations or any other text (e.g., - `path/to/file.ext`).

# Requirements

- Editing files in this session is FORBIDDEN.

# Query

[INSTRUCTIONS]
```

</details>

### 📄 Editing

_Implement new features, fix bugs, refactor code._

<details>
<summary><strong>WEB/API</strong></summary>

```
# Files

[SELECTED FILES]

# Output formatting

Whenever showing a new, updated, renamed, or deleted file, provide a brief explanation, then print the path in a markdown heading (e.g. ### New file: `src/examples/hello.py`, ### Updated file: `src/examples/hello.py`, ### Renamed file: `src/examples/hello.py` (old) `src/welcome.py` (new), ### Deleted file: `src/examples/hello.py`), followed by a markdown code block showing the original and updated code snippets with Git-style merge conflict syntax. When iteracted with the user, always assume none of your previously suggested changes have been applied, and base all changes on the originally provided files. Example:

[EXAMPLE]

# Task

[INSTRUCTIONS]
```

</details>

<details>
<summary><strong>CLI</strong></summary>

```
# Files

[SELECTED FILES]

# Requirements

- All necessary files for the [task](#task) were preloaded to [files](#files). Reading files is FORBIDDEN.
- Using tools or shell commands for discovery or information gathering (e.g., grep, glob, ls, git, etc.) is FORBIDDEN.
- Exception: If [task](#task) includes *.png image paths, read them using the appropriate tool.
- Exception: Perform file system operations (create, update, delete, rename, move) required to complete the [task](#task).

# Task

[INSTRUCTIONS]
```

</details>

### 📄 Asking

_Get explanations, plan features._

<details>
<summary><strong>WEB/API</strong></summary>

```
# Files

[SELECTED FILES]

# Task

[INSTRUCTIONS]
```

</details>

<details>
<summary><strong>CLI</strong></summary>

```
# Files

[SELECTED FILES]

# Requirements

- All necessary files for the [task](#task) were preloaded to [files](#files). Reading files is FORBIDDEN.
- Using tools or shell commands for discovery or information gathering (e.g., grep, glob, ls, git, etc.) is FORBIDDEN.
- Exception: If [task](#task) includes *.png image paths, read them using the appropriate tool.

# Task

[INSTRUCTIONS]
```

</details>

### 📄 Intelligent Search

_Narrow-down broader file selection._

<details>
<summary><strong>WEB</strong></summary>

```
# Files

[WORKSPACE FILES, A FOLDER OR SELECTED FILES]

# Task

Among the attached files, find the complete set of primary and structural files relevant to the query.

# Output formatting

Your response must begin with "**Intelligent file search results:**", then a bulleted list of file paths, followed by a brief explanation. Example:

**Intelligent file search results:**

- `src/index.ts`
- `src/greetings/hello.ts`
- `src/greetings/welcome.ts`

These files contain the core greeting logic and module exports.

# Query

[INSTRUCTIONS]
```

</details>

<details>
<summary><strong>API</strong></summary>

```
# Files

[WORKSPACE FILES, A FOLDER OR SELECTED FILES]

# Task

Among the attached files, find the complete set of primary and structural files relevant to the query.

# Output formatting

Output strictly as a bulleted list of file paths without explanations or any other text. Example:

- `src/index.ts`
- `src/greetings/hello.ts`
- `src/greetings/welcome.ts`

# Query

[INSTRUCTIONS]
```

</details>

<details>
<summary><strong>CLI</strong></summary>

```
# Files

[WORKSPACE FILES, A FOLDER OR SELECTED FILES]

# Task

Among the attached files, find the complete set of primary and structural files relevant to the query.

# Output formatting

Output strictly as a bulleted list of file paths without explanations or any other text. Example:

- `src/index.ts`
- `src/greetings/hello.ts`
- `src/greetings/welcome.ts`

# Requirements

- All necessary files for the [task](#task) were preloaded to [files](#files). Reading files is FORBIDDEN.
- Using tools or shell commands for discovery or information gathering (e.g., grep, glob, ls, git, etc.) is FORBIDDEN.

# Query

[INSTRUCTIONS]
```

</details>

### 📄 Code at Cursor

_Quality TAB completions from reasoning models._

<details>
<summary><strong>WEB</strong></summary>

````
# Files

[SELECTED FILES]

### File: `[ACTIVE FILE PATH]`

```
[PREFIX]<missing_text>[INSTRUCTIONS]</missing_text>[SUFFIX]
```

# Output formatting

Your response must begin with a markdown heading identifying the file and the cursor position, followed by a markdown code block containing the replacement text, followed by a brief explanation. The heading must be: "### Code at cursor: `[ACTIVE FILE PATH]` (ROW:COL)". Always refer to the symbol "<missing_text>" as "cursor position" and "replacement" as "completion". Example:

[EXAMPLE]

# Task

Find correct replacement text for the <missing_text> symbol.
````

</details>

<details>
<summary><strong>API</strong></summary>

````
# Files

[SELECTED FILES]

### File: `[ACTIVE FILE PATH]`

```
[PREFIX]<missing_text>[INSTRUCTIONS]</missing_text>[SUFFIX]
```

# Output formatting

Respond with replacement text within "replacement" XML tags, without explanations or any other text.
Example:
<replacement>!== undefined</replacement>

# Task

Find correct replacement text for the <missing_text> symbol.
````

</details>

<details>
<summary><strong>CLI</strong></summary>

````
# Files

[SELECTED FILES]

### File: `[ACTIVE FILE PATH]`

```
[PREFIX]<missing_text>[INSTRUCTIONS]</missing_text>[SUFFIX]
```

# Output formatting

Respond with replacement text within "replacement" XML tags, without explanations or any other text.
Example:
<replacement>!== undefined</replacement>

# Requirements

- All necessary files for the [task](#task) were preloaded to [files](#files). Reading files is FORBIDDEN.
- Using tools or shell commands for discovery or information gathering (e.g., grep, glob, ls, git, etc.) is FORBIDDEN.

# Task

Find correct replacement text for the <missing_text> symbol.
````

</details>

### 📄 Commit Messages

_Get change summaries adhering to your preferred style._

<details>
<summary><strong>WEB/API</strong></summary>

```

# Files

[SELECTED FILES WHEN EDITS WERE ACCEPTED]

# Changes

[STAGED CHANGES]

# Output formatting

Your response must begin with "**Commit message:**", then proceed with the message. Example:

**Commit message:** Bump version to 1.0.1

# Task

Write a brief and precise summary for the changes, limited to a single sentence. Because the summary will be used for a commit message, don't use any markdown formatting and don't include a trailing dot. Use an imperative tone to ensure clarity and focus on the primary change or purpose.
```

</details>

<details>
<summary><strong>CLI</strong></summary>

```
# Files

[SELECTED FILES WHEN EDITS WERE ACCEPTED]

# Changes

[STAGED CHANGES]

# Output formatting

Your response must begin with "**Commit message:**", then proceed with the message. Example:

**Commit message:** Bump version to 1.0.1

# Requirements

- All project's files were preloaded to [files](#files). You must work strictly within the provided context.
- Calling tools, including shell commands (e.g. grep, glob, ls, git, etc.) is FORBIDDEN.

# Task

Write a brief and precise summary for the changes, limited to a single sentence. Because the summary will be used for a commit message, don't use any markdown formatting and don't include a trailing dot. Use an imperative tone to ensure clarity and focus on the primary change or purpose.
```

</details>

### 📄 Patch Repair

_Apply malformed edits._

<details>
<summary><strong>WEB/API</strong></summary>

```
[ORIGINAL FILE]

[MALFORMED EDITS]

# Output formatting

Your response must begin with a markdown heading identifying the file, followed by a markdown code block containing the updated file. The heading must be: "### Patch repair: `path/to/file.ext`". Example:

[EXAMPLE]

# Task

Apply the attached changes to the file without explanations or any other text.
```

</details>

<details>
<summary><strong>CLI</strong></summary>

```
# File: `[FILE PATH]`

[ORIGINAL FILE CONTENT]

[MALFORMED EDITS]

# Output formatting

Your response must begin with a markdown heading identifying the file, followed by a markdown code block containing the updated file. The heading must be: "### Patch repair: `path/to/file.ext`". Example:

[EXAMPLE]

# Requirements

- Calling tools, including shell commands (e.g. grep, glob, ls, git, etc.) is FORBIDDEN.

# Task

Apply the attached changes to the file without explanations or any other text.
```

</details>

### 📄 Voice Input

_Transcribe speech-to-text with file awareness._

<details>
<summary><strong>API</strong></summary>

```
# Files

[FILES SEEN DURING RECORDING]

# Task

Transcribe using clean verbatim. Remove filler words (such as 'um,' 'uh,' 'like'), false starts, and stutters. Preserve the speaker's exact words, slang, and sentence structure, but use natural punctuation and sentence breaks to ensure readability.

# Output formatting

Respond with the audio transcription or the word INAUDIBLE, without explanations or any other text.
```

</details>

<details>
<summary><strong>CLI</strong></summary>

```
# Files

[FILES SEEN DURING RECORDING]

# Task

Transcribe using clean verbatim. Remove filler words (such as 'um,' 'uh,' 'like'), false starts, and stutters. Preserve the speaker's exact words, slang, and sentence structure, but use natural punctuation and sentence breaks to ensure readability.

Audio file: `[AUDIO_FILE_PATH]`

# Output formatting

Respond with the audio transcription or the word INAUDIBLE, without explanations or any other text.

# Requirements

- All necessary files for the [task](#task) were preloaded to [files](#files). Reading any other files is FORBIDDEN.
- Calling tools, including shell commands (e.g. grep, glob, ls, git, etc.) is FORBIDDEN.
- Exception: If [task](#task) includes *.wav audio file paths, read them using the appropriate tool.
```

</details>

## Commands

### Code at Cursor

- `CWC: Code at Cursor` - Get an inline snippet while using the current context.
- `CWC: Code at Cursor using...` - Inline snippet with configuration selection.
- `CWC: Code at Cursor with Instructions` - Inline snippet with instructions.
- `CWC: Code at Cursor with Instructions using...` - Inline snippet with instructions and configuration selection.

### Context

- `CWC: Save File Selection` - Save the current context.
- `CWC: Restore File Selection` - Restore a saved context.
- `CWC: Select Workspace File...` - Select a file from the workspace.
- `CWC: Search Files...` - Find files based on a search query.
- `CWC: Agentic Search...` - Find task-relevant files using a headless CLI invocation.
- `CWC: Select Clipboard Paths...` - Select files based on paths in your clipboard.
- `CWC: Select Unstaged Files...` - Select files with unstaged changes.
- `CWC: Select Files of Commit...` - Select files modified in a specific commit.

### Copy

- `CWC: Copy Markdown` - Copy contents of the current file selection.
- `CWC: Copy Markdown of Open Editors` - Copy contents of file selection in open editors.
- `CWC: Copy Paths...` - Copy paths of the current file selection.
- `CWC: Copy Paths of Open Editors...` - Copy paths of file selection in open editors.

### Commit messages

- `CWC: Commit Changes...` - Generate commit message in your preferred style and commit.

### Checkpoints

- `CWC: Create New Checkpoint` - Create a checkpoint of the workspace state.
- `CWC: Restore Older Checkpoint` - Restore the next checkpoint on the list.
- `CWC: Restore Newer Checkpoint` - Restore the previous checkpoint on the list.

### Misc

- `CWC: New Code Review...` - See manual or external edits as they come in.
- `CWC: Run Agent in Terminal...` - Use a configuration for a traditional session.
- `CWC: Duplicate Workspace` - Copy the extension's state in a new window.
- `CWC: Check for Updates` - Check for extension updates.
- `CWC: Install Specific Version...` - Install a specific version of the extension.
- `CWC: Uninstall Browser` - Close the Chromium browser and remove its installation data.

## Building from source

### Prerequisites

- [Node.js](https://nodejs.org/) (22.x recommended)
- [pnpm](https://pnpm.io/)

### Steps

1. Clone the repository:
   `git clone https://github.com/CodeWebChat/CWC.git && cd CWC`
2. Install workspace dependencies:
   `pnpm install`
3. Navigate to the editor app and build the package:
   `cd apps/editor && pnpm run build`
4. Install the generated `.vsix` file in VS Code:
   Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`), run **Extensions: Install from VSIX...**, and select the newly created file.

<hr />

Copyright © 2026 [Robert Piosik](https://x.com/robertpiosik) \
E-mail: robertpiosik@gmail.com
