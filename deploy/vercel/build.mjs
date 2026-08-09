/**
 * Construit la landing page d'Etch depuis la source, pas depuis une copie.
 *
 * Le HTML n'est pas committé dans le dépôt : sa liste d'opérations sort du
 * registre au moment du build, exactement comme les reference.md des skills.
 * Déposer ici un instantané aurait donc divergé du code en une semaine. On
 * clone et on rejoue le même `npm run build:site`.
 */

import { execSync } from 'node:child_process';
import { cpSync, mkdirSync } from 'node:fs';

const REPO = 'https://github.com/kelvynlaine/Etch.git';
const run = (command, cwd) => execSync(command, { cwd, stdio: 'inherit' });

run(`git clone --depth 1 ${REPO} repo`);

// `--force` parce que le package.json d'Etch déclare `"os": ["darwin"]`, et npm
// fait respecter ce champ. Ce champ existe pour empêcher d'installer l'agent là
// où il ne pourra pas tourner — ce n'est pas ce qu'on fait ici : on construit
// une page statique dans un conteneur jetable, et `etch ops` se contente de
// lire le registre, sans envoyer le moindre Apple Event. C'est aussi pour ça
// que le workflow GitHub Actions, lui, tourne sur macOS sans `--force` : il
// construit le vrai agent, pas un site.
run('npm install --force --no-audit --no-fund', 'repo');
run('npm run build', 'repo');
run('npm run build:site', 'repo');

mkdirSync('public', { recursive: true });
cpSync('repo/site/index.html', 'public/index.html');
console.log('public/index.html construit depuis', REPO);
