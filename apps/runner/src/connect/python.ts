// How a project of Python installs, tests and starts in a closed space. What
// it needs goes into a venv inside the folder.
import type { Files } from "./detect.ts";
import type { Recipe } from "./recipes.ts";

/** A tool that installs, kept apart from what the project needs. */
const tool = (name: string) =>
  `python3 -m venv "$HOME/.tools" && "$HOME/.tools/bin/pip" install --quiet ${name}`;

export async function pythonRecipe(files: Files): Promise<Recipe | undefined> {
  const has = (p: string) => files.paths.includes(p);
  const project = await files.read("pyproject.toml");
  const lists = files.paths.filter((p) =>
    /^(requirements([-_.][\w-]+)?\.txt|requirements\/(base|dev|test|tests|local)\.txt)$/.test(
      p,
    ),
  );
  const setup = has("setup.py") || has("setup.cfg");
  if (project === undefined && !lists.length && !setup && !has("manage.py"))
    return undefined;

  const texts = [
    project ?? "",
    ...(await Promise.all(
      [...lists, "setup.py", "setup.cfg", "Pipfile"].map(
        async (p) => (await files.read(p)) ?? "",
      ),
    )),
  ].join("\n");
  const names = (name: string) =>
    new RegExp(
      `(^|["'\\s])${name}(\\[[\\w,-]+\\])?\\s*([<>=~!;,"'\\n]|$)`,
      "im",
    ).test(texts);
  const least = /requires-python\s*=\s*["']>=\s*(\d+\.\d+)/.exec(texts)?.[1];
  const needs: Recipe["needs"] = [
    { tool: "python", ...(least ? { version: least } : {}) },
  ];

  const tests = files.paths.some((p) =>
    /(^|\/)(test_[^/]*|[^/]*_test|tests)\.py$/.test(p),
  );
  let pytest =
    names("pytest") ||
    /\[tool\.pytest/.test(texts) ||
    has("pytest.ini") ||
    has("conftest.py") ||
    has("tests/conftest.py");
  if (tests && !pytest)
    for (const path of files.paths
      .filter((p) => /(^|\/)test_[^/]*\.py$/.test(p))
      .slice(0, 10))
      if (/^(import|from) pytest\b/m.test((await files.read(path)) ?? ""))
        pytest = true;

  let install: string;
  let plain: string;
  if (has("uv.lock")) {
    install = `${tool("uv")} && UV_PYTHON_DOWNLOADS=never UV_PYTHON="$(command -v python3)" UV_PROJECT_ENVIRONMENT=.venv "$HOME/.tools/bin/uv" sync --all-extras --all-groups`;
    // A package of the project for tests may lie outside what uv keeps.
    if (pytest)
      install += ` && "$HOME/.tools/bin/uv" pip install --python .venv/bin/python pytest`;
    plain = "uv sync";
  } else if (has("poetry.lock") || /\[tool\.poetry\]/.test(texts)) {
    install = `${tool("poetry")} && POETRY_VIRTUALENVS_IN_PROJECT=true "$HOME/.tools/bin/poetry" install --no-interaction`;
    plain = "poetry install";
  } else {
    const steps = [
      "python3 -m venv .venv",
      ".venv/bin/pip install --quiet --upgrade pip",
    ];
    for (const list of lists)
      steps.push(`.venv/bin/pip install --quiet -r ${list}`);
    const extras =
      /\[project\.optional-dependencies\]([\s\S]*?)(\n\[|$)/.exec(texts)?.[1] ??
      "";
    const groups =
      /\[dependency-groups\]([\s\S]*?)(\n\[|$)/.exec(texts)?.[1] ?? "";
    const wanted = (block: string) =>
      [...block.matchAll(/^([\w-]+)\s*=/gm)]
        .map((m) => m[1] as string)
        .filter((n) => /^(dev|test|tests|testing)$/.test(n));
    if (setup || /\[(project|build-system)\]/.test(texts)) {
      const own = wanted(extras);
      steps.push(
        `.venv/bin/pip install --quiet -e "${own.length ? `.[${own.join(",")}]` : "."}"`,
      );
    }
    for (const group of wanted(groups))
      steps.push(`.venv/bin/pip install --quiet --group ${group}`);
    if (pytest) steps.push(".venv/bin/pip install --quiet pytest");
    install = steps.join(" && ");
    plain = lists.length ? `pip install -r ${lists[0]}` : "pip install -e .";
  }

  // Django sets itself up only for its own command.
  const test = !tests
    ? undefined
    : pytest
      ? ".venv/bin/python -m pytest"
      : has("manage.py")
        ? ".venv/bin/python manage.py test"
        : ".venv/bin/python -m unittest discover";

  // A list of static files is only there after they were collected.
  if (has("manage.py"))
    for (const path of files.paths.filter((p) => /settings[\w/]*\.py$/.test(p)))
      if (
        /Manifest\w*StaticFilesStorage/.test((await files.read(path)) ?? "")
      ) {
        install += " && .venv/bin/python manage.py collectstatic --noinput";
        break;
      }

  let kind: Recipe["run"]["kind"] = "tests_only";
  let start: string | undefined;
  let shown: string | undefined;
  const own = /^\s*name\s*=\s*["']([\w.-]+)["']/m
    .exec(project ?? "")?.[1]
    ?.toLowerCase();
  const sources = files.paths
    .filter(
      (p) =>
        /\.py$/.test(p) &&
        !/(^|\/)(tests?|examples?|docs)\//.test(p) &&
        p.split("/").length <= 3,
    )
    .sort(
      (a, b) =>
        Number(!/(^|\/)(main|app|wsgi|asgi|server|__init__)\.py$/.test(a)) -
          Number(!/(^|\/)(main|app|wsgi|asgi|server|__init__)\.py$/.test(b)) ||
        a.split("/").length - b.split("/").length,
    );
  const find = async (made: RegExp) => {
    for (const path of sources.slice(0, 40)) {
      const found = made.exec((await files.read(path)) ?? "");
      if (!found) continue;
      const module = path
        .replace(/\.py$/, "")
        .replace(/\/__init__$/, "")
        .replace(/^src\//, "")
        .replaceAll("/", ".");
      if (/^[\w.]+$/.test(module)) return { module, name: found[1] };
    }
    return undefined;
  };
  const extra = (name: string) => {
    if (!names(name))
      install += ` && .venv/bin/python -m pip --version >/dev/null 2>&1 && .venv/bin/python -m pip install --quiet ${name}`;
  };
  if (has("manage.py")) {
    kind = "opens";
    start =
      ".venv/bin/python manage.py migrate && .venv/bin/python manage.py runserver 127.0.0.1:{port}";
    shown = "python manage.py runserver";
  } else if (own !== "fastapi" && /(^|["'\s])fastapi\b/i.test(texts)) {
    const app = await find(/^(\w+)\s*(?::\s*\w+\s*)?=\s*FastAPI\(/m);
    if (app) {
      extra("uvicorn");
      kind = "opens";
      start = `.venv/bin/python -m uvicorn ${app.module}:${app.name} --port {port}`;
      shown = `uvicorn ${app.module}:${app.name}`;
    }
  } else if (own !== "flask" && /(^|["'\s])flask\b/i.test(texts)) {
    const app =
      (await find(/^(\w+)\s*=\s*Flask\(__name__/m)) ??
      (await find(/^def (create_app)\(/m));
    if (app) {
      kind = "opens";
      start = `.venv/bin/python -m flask --app ${app.module}:${app.name} run --port {port}`;
      shown = `flask --app ${app.module} run`;
    }
  }
  if (!start) {
    const app = await find(/\b\w*HTTPServer\s*\(/);
    if (app) {
      kind = "opens";
      start = `.venv/bin/python -m ${app.module}`;
      shown = `python -m ${app.module}`;
    }
  }
  const script =
    /\[(?:project|tool\.poetry)\.scripts\]\s*\n\s*["']?([\w.-]+)["']?\s*=/.exec(
      project ?? "",
    )?.[1];
  if (!start && script) {
    kind = "command";
    start = `.venv/bin/${script} --help`;
    shown = `${script} --help`;
  }
  return {
    needs,
    run: {
      kind,
      install,
      ...(test ? { test } : {}),
      ...(start ? { start } : {}),
      settings: [],
    },
    plain: {
      install: plain,
      ...(test ? { test: test.replace(".venv/bin/python -m ", "") } : {}),
      ...(shown ? { start: shown } : {}),
    },
  };
}
