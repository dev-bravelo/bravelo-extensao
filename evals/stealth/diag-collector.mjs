// Coletor local do diagnóstico do Navegador Real: a página diag.html da extensão manda o anel de tempos para
// http://127.0.0.1:47399/nr-diag; este servidor grava o último recebido em <saida>. Só escuta em 127.0.0.1.
// Uso: node diag-collector.mjs <arquivo-saida.json>
import fs from "node:fs";
import http from "node:http";

const outFile = process.argv[2];
if (!outFile) throw new Error("uso: node diag-collector.mjs <arquivo-saida.json>");
http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.method === "POST" && req.url === "/nr-diag") {
        try {
          JSON.parse(body);
          fs.writeFileSync(outFile, body);
        } catch {}
      }
      res.writeHead(204, { "access-control-allow-origin": "*" });
      res.end();
    });
  })
  .listen(47399, "127.0.0.1", () => console.log("coletor em 127.0.0.1:47399"));
