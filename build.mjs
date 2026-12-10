import { mkdir, copyFile, readdir } from 'node:fs/promises';

await mkdir(new URL('./dist/src/', import.meta.url), { recursive:true });
await copyFile(new URL('./index.html',import.meta.url),new URL('./dist/index.html',import.meta.url));
for (const file of await readdir(new URL('./src/',import.meta.url))) {
  if (/\.(js|css)$/.test(file)) await copyFile(new URL('./src/'+file,import.meta.url),new URL('./dist/src/'+file,import.meta.url));
}
