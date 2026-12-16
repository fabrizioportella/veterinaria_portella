import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import { backup, DatabaseSync } from "node:sqlite";
import path from "node:path";

export async function backupDatabase(sourcePath: string, destinationPath: string) {
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  try {
    return await backup(source, destinationPath);
  } finally {
    source.close();
  }
}

function copyPrivateDirectory(source: string, destination: string): number {
  const stat = lstatSync(source);
  if (stat.isSymbolicLink()) {
    throw new Error("No se permiten enlaces simbólicos en los archivos tributarios");
  }
  if (stat.isDirectory()) {
    mkdirSync(destination, { mode: 0o700 });
    let filesCopied = 0;
    for (const entry of readdirSync(source)) {
      filesCopied += copyPrivateDirectory(
        path.join(source, entry),
        path.join(destination, entry)
      );
    }
    chmodSync(destination, 0o700);
    return filesCopied;
  }
  if (!stat.isFile()) {
    throw new Error("Tipo de archivo tributario no permitido en el respaldo");
  }
  copyFileSync(source, destination);
  chmodSync(destination, 0o600);
  return 1;
}

export function backupSunatArtifacts(sourceDirectory: string, destinationDirectory: string) {
  if (!existsSync(sourceDirectory)) return 0;
  if (existsSync(destinationDirectory)) {
    throw new Error("La carpeta de respaldo de archivos SUNAT ya existe");
  }
  return copyPrivateDirectory(sourceDirectory, destinationDirectory);
}
