// All icon packs live under mods/bmods/assets/icons. Herdr resolves these paths
// from the app home; this module keeps their names out of the views.
export const ICON_ROOT = "mods/bmods/assets/icons";

const PROGRAM_ALIASES = {
  agent: "agent",
  shell: "shell",
  program: "program",
  "claude-code": "claude",
  code: "vscode",
  "code-insiders": "vscode",
};

// Only names present in base-icons are used. Keep an explicit filename list so
// an unknown program cannot produce a broken image path in a tab.
const BASE_FILES = new Set(["agent.svg","alacritty.svg","amp.svg","ansible.svg","antigravity.svg","apt.svg","astro.svg","biome.svg","brew.svg","bun.svg","caddy.svg","cargo.svg","claude.svg","cmake.svg","codex.svg","command-code.svg","composer.svg","copilot.svg","crush.svg","curl.svg","cursor.svg","dart.svg","deno.svg","django-admin.svg","dnf.svg","docker.svg","dotnet.svg","dsh-tui.svg","electron.svg","emacs.svg","erl.svg","esbuild.svg","eslint.svg","expo.svg","fastapi.svg","ffmpeg.svg","flask.svg","flutter.svg","fly.svg","gcloud.svg","gemini.svg","gh.svg","ghci.svg","git.svg","glab.svg","go.svg","goose.svg","gradle.svg","grok.svg","helm.svg","hermes.svg","htop.svg","hx.svg","iex.svg","java.svg","jest.svg","julia.svg","jupyter.svg","kimi.svg","kiro.svg","kotlin.svg","kubectl.svg","lazygit.svg","less.svg","lua.svg","make.svg","mastracode.svg","mongosh.svg","muse.svg","mvn.svg","mysql.svg","nano.svg","netlify.svg","next.svg","nginx.svg","nix.svg","node.svg","npm.svg","nuxt.svg","nvim.svg","ocaml.svg","ollama.svg","omp.svg","opencode.svg","pacman.svg","perl.svg","php.svg","pi.svg","pig.svg","pnpm.svg","podman.svg","poetry.svg","prettier.svg","prime-agent.svg","prisma.svg","program.svg","psql.svg","pytest.svg","python.svg","qoder.svg","r.svg","redis-cli.svg","rg.svg","ruby.svg","ruff.svg","scala.svg","shell.svg","sqlite3.svg","ssh.svg","supabase.svg","swift.svg","tauri.svg","terraform.svg","tmux.svg","tsc.svg","turbo.svg","uv.svg","vercel.svg","vim.svg","vite.svg","vitest.svg","webpack.svg","wezterm.svg","wrangler.svg","yarn.svg","zig.svg"]);
export const BASE_ICON_NAMES = BASE_FILES;

// A caller's own programs.json icon still wins; otherwise resolve a known key
// against the base pack, then fall back to Herdr's generic program mark.
export function programIcon(program) {
  if (program?.icon) return program.icon;
  const key = String(program?.key ?? "").toLowerCase();
  if (!key) return null;
  const file = BASE_FILES.has(key + ".svg")
    ? key + ".svg"
    : BASE_FILES.has((PROGRAM_ALIASES[key] ?? "program") + ".svg")
      ? (PROGRAM_ALIASES[key] ?? "program") + ".svg"
      : "program.svg";
  return `${ICON_ROOT}/base-icons/${file}`;
}

export function fileIcon(name) {
  return `${ICON_ROOT}/vsicons/${name}`;
}

export function uiIcon(name) {
  return `${ICON_ROOT}/ui/${name}`;
}

export function zedIcon(name) {
  return `${ICON_ROOT}/zed/${name}`;
}
