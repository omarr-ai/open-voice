import { spawn } from "node:child_process";

const executable = process.argv[2];
if (!executable) throw new Error("Pass the path to the Open Voice executable.");
if (!process.stdin.isTTY) throw new Error("Use an interactive terminal for credential entry.");

process.stdout.write("Enter your OpenRouter key (hidden): ");
process.stdin.setRawMode(true);
process.stdin.resume();
let secret = "";
process.stdin.on("data", (chunk) => {
  for (const character of chunk.toString()) {
    if (character === "\u0003") process.exit(130);
    if (character === "\r" || character === "\n") {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.removeAllListeners("data");
      const child = spawn(executable, ["--store-openrouter-key"], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
      child.stdin.end(secret.trim());
      secret = "";
      child.on("exit", (code) => { process.stdout.write(code === 0 ? "\nKey saved in the operating system credential store.\n" : "\nCould not save the key.\n"); process.exit(code || 0); });
      child.on("error", () => { process.stdout.write("\nCould not start Open Voice.\n"); process.exit(1); });
      return;
    }
    if (character === "\u007f" || character === "\b") secret = secret.slice(0, -1);
    else secret += character;
  }
});
