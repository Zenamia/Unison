# Unisson — La Fabrique à tubes

Jeu musical francophone et arabophone pour 2 à 30 équipes, avec une tablette ou un téléphone par équipe. Le grand écran pilote les étapes. Le nom du dépôt est `Unison` et le projet Vercel s’appelle `unisson-game`.

| Vue | Rôle |
| --- | --- |
| [Grand écran](https://unisson-game.vercel.app/ecran) | Inscriptions, roulette, questions, écoute, ouverture et clôture du vote, palmarès |
| [Tablette](https://unisson-game.vercel.app/jouer) | Nom, effectif, avatar, photo facultative, défis, création, note de 0 à 10 |
| [Régie](https://unisson-game.vercel.app/regie) | Suivi des connexions et des votes, capacité totale, durée par question |

Le grand écran et la régie demandent le code d’animation. Les deux vues permettent de réinitialiser la salle après confirmation. Une remise à zéro concerne toutes les équipes.

## Déroulé

- La roue affiche les portraits jusqu’à 12 équipes, puis des numéros associés à un répertoire de noms. Chaque tirage prend en compte les équipes actives qui attendent encore leur passage.
- Les autres équipes ont par défaut 30 secondes pour répondre à chacune des trois questions, dans l’ordre du style musical, de la phrase imposée et de la langue (français ou arabe). La deuxième question propose quatre idées aléatoires par tablette. L’équipe peut retoucher la phrase ou saisir la sienne. Chaque envoi compte pour le tirage, y compris quand plusieurs équipes soumettent la même phrase.
- La tablette prépare les paroles via Vercel AI Gateway. En cas de refus du modèle principal ou de réponse inexploitable, un second modèle prend le relais. Le texte initial reste disponible pour son équipe en cas d’échec. Après validation du texte, le serveur envoie le morceau à Suno via Kie. Les prises doivent durer au moins 60 secondes. La diffusion est limitée à 60 secondes avec un fondu de fin. Les paroles minutées permettent de contrôler la concordance et de suivre la chanson quand elles sont disponibles.
- La photo d’équipe est facultative à l’inscription. La création d’affiche et l’export PNG se font dans le navigateur. Le grand écran reçoit l’affiche si l’équipe autorise la projection.
- Les commandes d’ambiance du grand écran agissent localement. Une première interaction permet au navigateur de démarrer la boucle si le son est activé. Le bouton Musique permet de la lancer explicitement. La musique d’ambiance s’interrompt pour l’écoute.

## Installation et tests

Utiliser Node.js 24 et npm depuis la racine du dépôt.

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

Les tests fonctionnent avec une salle en mémoire et sans identifiants. La suite navigateur vérifie la reprise d’un brouillon, la musique et le cadrage de la scène sur six formats, ainsi que les tirages et la position du pointeur aux formats 1280 × 720, 1920 × 1080 et 1024 × 768. Définir `CHROMIUM` pour choisir un autre exécutable et `UNISSON_SHOTS` pour changer le répertoire des captures. Pour lancer l’application complète en développement, utiliser `vercel dev` avec un stockage de test séparé de la salle de production. Une vraie génération peut consommer des crédits.

## Serveur et stockage

`vercel.json` expose les pages de `public/` et redirige les appels `/api/live/*` vers `api/unisson.mjs`. La logique de salle est dans `lib/room.mjs`. Les lectures simultanées sur une instance partagent un instantané pendant au plus 550 ms. Chaque réponse est filtrée selon l’identité. Les écritures groupées conservent le contrôle de révision en base.

Configurer exclusivement sur le serveur les variables suivantes.

| Variable | Usage |
| --- | --- |
| `LIVE_HOST_CODE` | Accès de l’animateur et de la régie |
| `SUPABASE_URL` | Origine HTTPS du projet Supabase |
| `UNISSON_DATA_TOKEN` | Jeton privé du service de données |
| `KIE_API_KEY` | Génération musicale |
| `AI_GATEWAY_API_KEY` | Facultative si Vercel fournit le jeton OIDC pour les paroles |

Pour un nouveau stockage, appliquer `supabase/migrations/unisson_live_storage.sql`. Le schéma privé conserve la salle, les médias et l’empreinte d’accès. Générer un jeton aléatoire de 32 octets en base64url sans remplissage, puis placer uniquement son empreinte SHA-256 hexadécimale dans `unisson_game.settings` à l’identifiant 1. La fonction Edge `supabase/functions/unisson-data` vérifie elle-même le jeton transmis par le serveur et utilise `SUPABASE_DB_URL`. La passerelle de cette fonction doit accepter cette authentification personnalisée. Conserver les clés, les exports de salle et toutes les données des joueurs hors du dépôt.

## Ressources

Le dépôt inclut les illustrations, la boucle musicale originale et les polices Bricolage Grotesque, Manrope et Alexandria accompagnées de leurs licences. Le QR fourni pointe vers le domaine de production. Le remplacer pour une autre adresse.

Les pistes et clips Envato sont livrés séparément dans le déploiement autorisé du jeu. Pour une autre installation, utiliser des médias disposant des droits nécessaires aux emplacements suivants.

- `public/loops/` contient `disco.mp4`, `equalizer.mp4`, `floating-notes.mp4`, `neon-bounce.mp4` et `sparkling-wave.mp4`.
- `public/live-sfx/` contient `click.mp3`, `open.mp3` et `reveal.mp3`.

Sans ces fichiers, le décor reste à l’écran et Web Audio prend le relais pour les bruitages.
