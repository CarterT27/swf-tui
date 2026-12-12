import { App } from "./app.js";
import { MODE_ORDER, type Mode } from "./game.js";
import { Terminal } from "./terminal.js";

declare const __VERSION__: string | undefined;
const VERSION = typeof __VERSION__ === "string" ? __VERSION__ : "dev";

const HELP = `trio-tui ${VERSION}: find matching card groups in your terminal

Usage: trio-tui [mode | history] [options]

Modes: ${MODE_ORDER.join(", ")}   (start straight into a game)
history   show statistics and past games

Options:
  --text        draw cards with text, even if kitty graphics are available
  --graphics    force kitty graphics (e.g. when auto-detection fails)
  -h, --help    show this help
  -v, --version show the version

In game: press the key shown on a card (or click it) to select it.
  esc  clear selection / leave game     /  hint     ctrl+c  quit
In the menu, h opens your history.
`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    process.stdout.write(HELP);
    return;
  }
  if (args.includes("-v") || args.includes("--version")) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  const forceText = args.includes("--text");
  const forceGraphics = args.includes("--graphics");
  const positional = args.filter((a) => !a.startsWith("-"));
  let startMode: Mode | undefined;
  const startHistory = positional[0] === "history";
  if (positional[0] && !startHistory) {
    if (!(MODE_ORDER as string[]).includes(positional[0])) {
      process.stderr.write(`Unknown mode "${positional[0]}". Choose one of: ${MODE_ORDER.join(", ")}\n`);
      process.exitCode = 2;
      return;
    }
    startMode = positional[0] as Mode;
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write("trio-tui needs an interactive terminal.\n");
    process.exitCode = 1;
    return;
  }

  const term = new Terminal();
  let app: App | undefined;
  const restore = () => {
    app?.saveGame();
    term.stop();
  };
  process.on("exit", restore);
  for (const sig of ["SIGTERM", "SIGHUP"] as const) {
    process.on(sig, () => {
      restore();
      process.exit(0);
    });
  }
  process.on("uncaughtException", (err) => {
    restore();
    console.error(err);
    process.exit(1);
  });

  term.start();
  const caps = await term.detect();
  let graphics = caps.graphics && !process.env.TMUX;
  if (forceGraphics) graphics = true;
  if (forceText) graphics = false;
  term.usesGraphics = graphics;
  if (caps.kittyKeyboard) term.enableKittyKeyboard();

  app = new App(term, { graphics, caps, startMode, startHistory });
  await app.run();
  restore();
  process.exit(0);
}

main();
