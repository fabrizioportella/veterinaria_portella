import { chmodSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
  backupDatabase,
  backupSunatArtifacts,
} from "../src/lib/database-backup";

async function main() {
  const root = process.cwd();
  const source = path.join(root, "data", "veterinaria.db");
  if (!existsSync(source)) {
    throw new Error("No existe data/veterinaria.db; inicia primero la aplicación.");
  }

  const destinationDir = path.join(root, "backups");
  mkdirSync(destinationDir, { recursive: true, mode: 0o700 });
  chmodSync(destinationDir, 0o700);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const destination = path.join(destinationDir, `veterinaria-${timestamp}.db`);
  const pages = await backupDatabase(source, destination);
  chmodSync(destination, 0o600);
  console.log(`Respaldo SQLite creado: ${destination} (${pages} páginas).`);
  const artifactsDestination = path.join(
    destinationDir,
    `veterinaria-${timestamp}-sunat-artifacts`
  );
  const artifacts = backupSunatArtifacts(
    path.join(root, "data", "sunat-artifacts"),
    artifactsDestination
  );
  if (artifacts > 0) {
    console.log(`Archivos SUNAT respaldados: ${artifactsDestination} (${artifacts} archivos).`);
  }
}

main().catch((error: unknown) => {
  console.error("No se pudo crear el respaldo:", error);
  process.exitCode = 1;
});
