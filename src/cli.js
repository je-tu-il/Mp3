#!/usr/bin/env node
const path = require('node:path');
const { processDirectory, DEFAULT_RULES } = require('./processor');

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--folder' || argument === '-d') options.folder = args[++index];
    else if (argument === '--rename' || argument === '-r') options.rename = args[++index];
    else if (argument === '--genre' || argument === '-g') options.genre = args[++index];
    else if (argument === '--keep-year') options.removeYear = false;
    else throw new Error(`Option inconnue: ${argument}`);
  }
  return options;
}

function printHelp() {
  console.log(`Usage: npm run cli -- --folder <dossier> [options]

Options:
  -d, --folder <chemin>       Dossier contenant les MP3 (obligatoire)
  -r, --rename <modele>       Modele, ex: "%titre% - %album%"
  -g, --genre <genre>         Genre a appliquer a chaque fichier
      --keep-year             Conserver l'annee/date
  -h, --help                  Afficher cette aide

Valeurs automatiques par defaut:
  renommage: ${DEFAULT_RULES.rename}
  genre: ${DEFAULT_RULES.genre}
  suppression annee/date: oui`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  if (!options.folder) throw new Error('Le parametre --folder est obligatoire.');

  const result = await processDirectory(path.resolve(options.folder), {
    rename: options.rename,
    genre: options.genre,
    removeYear: options.removeYear
  });

  console.log(`Traitement termine: ${result.succeeded}/${result.total} fichier(s) traite(s).`);
  for (const item of result.results) {
    console.log(item.status === 'ok' ? `  OK  ${item.source} -> ${item.target}` : `  ERR ${item.source}: ${item.error}`);
  }
  if (result.failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`Erreur: ${error.message}`);
  process.exitCode = 1;
});