const OTHER = /[^\x00-\x7F](?<=\p{L})/u;

export function check({ files }) {
  const findings = [];
  for (const file of files) {
    file.lines.forEach((text, i) => {
      if (OTHER.test(text)) findings.push({ line: i + 1, message: `holds text in another language: "${text.trim().slice(0, 80)}"` });
    });
  }
  return findings;
}
