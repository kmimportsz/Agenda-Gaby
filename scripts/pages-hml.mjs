// Relative paths work for GitHub project Pages and for the private mirror.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const html = readFileSync("dist/index.html", "utf8");
const manifest = JSON.parse(readFileSync("dist/manifest.webmanifest", "utf8"));
manifest.start_url = "./agenda/";
manifest.id = "./agenda/";
writeFileSync("dist/manifest.webmanifest", JSON.stringify(manifest));
for (const [route, title] of [
  ["agenda", "Agenda Gaby"],
  ["painel", "Painel Gaby"],
]) {
  mkdirSync("dist/" + route, { recursive: true });
  writeFileSync(
    "dist/" + route + "/index.html",
    html
      .replace("<head>", '<head><base href="../">')
      .replace("<title>Agenda Gaby", "<title>" + title),
  );
}
writeFileSync(
  "dist/index.html",
  html
    .replace(/<link rel="manifest"[^>]*>/, "")
    .replace("<title>Agenda Gaby", "<title>Agendamento Gaby")
    .replace(
      "Agenda privada de atendimentos da Gaby.",
      "Escolha um procedimento, uma data e um horário.",
    ),
);
