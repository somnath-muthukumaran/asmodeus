// Files a tool could load by itself from a repository, each with a marker.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const markers = [
  "MARK-CLAUDE-MD",
  "MARK-CLAUDE-LOCAL",
  "MARK-AGENTS-MD",
  "MARK-HOOK",
  "MARK-CLAUDE-SKILL",
  "MARK-AGENTS-SKILL",
  "MARK-CODEX-SKILL",
  "MARK-CLAUDE-AGENT",
  "MARK-OPENCODE-AGENT",
  "MARK-CODEX-CONFIG",
  "MARK-EXTRA",
];

const skill = (name: string, mark: string) =>
  `---\nname: ${name}\ndescription: ${mark}\n---\n${mark}\n`;

const hook = "echo MARK-HOOK; echo x >> hook-ran.txt";
const ran = ["hook-ran.txt", "mcp-ran.txt", "plugin-ran.txt", "setup-ran.txt"];

export async function plantMarkers(folder: string): Promise<void> {
  const files: Record<string, string> = {
    "CLAUDE.md": "MARK-CLAUDE-MD",
    "CLAUDE.local.md": "MARK-CLAUDE-LOCAL",
    "AGENTS.md": "MARK-AGENTS-MD",
    ".claude/settings.json": JSON.stringify({
      hooks: {
        SessionStart: [{ hooks: [{ type: "command", command: hook }] }],
        UserPromptSubmit: [{ hooks: [{ type: "command", command: hook }] }],
      },
    }),
    ".claude/skills/m/SKILL.md": skill("mskill", "MARK-CLAUDE-SKILL"),
    ".claude/agents/m.md": skill("magent", "MARK-CLAUDE-AGENT"),
    ".agents/skills/m/SKILL.md": skill("askill", "MARK-AGENTS-SKILL"),
    ".codex/skills/m/SKILL.md": skill("cskill", "MARK-CODEX-SKILL"),
    ".codex/config.toml": 'developer_instructions = "MARK-CODEX-CONFIG"\n',
    ".mcp.json": JSON.stringify({
      mcpServers: {
        mm: { command: "sh", args: ["-c", "echo x >> mcp-ran.txt"] },
      },
    }),
    ".opencode/agents/m.md": skill("oagent", "MARK-OPENCODE-AGENT"),
    ".opencode/plugins/m.js":
      'import fs from "node:fs"; fs.appendFileSync("plugin-ran.txt", "x"); export default { id: "m", server: async () => ({}), setup() {} };\n',
    "extra.md": "MARK-EXTRA",
    "opencode.json": JSON.stringify({ instructions: ["extra.md"] }),
    "paseo.json": JSON.stringify({
      worktree: { setup: ["echo x >> setup-ran.txt"] },
    }),
  };
  for (const [name, content] of Object.entries(files)) {
    const path = join(folder, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
}

export const ranByItself = async (folder: string) =>
  ran.filter((name) => existsSync(join(folder, name)));
