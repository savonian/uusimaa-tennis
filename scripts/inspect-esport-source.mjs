import { writeFile } from 'node:fs/promises';
for (const file of ['calendar_iksu.js', 'main.js']) {
  const url = `https://varaus.esportcenter.fi/varaus/index.php?get_file&case=javascript&filename=${file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  await writeFile(`.artifacts/esport-${file}`, await response.text());
}
