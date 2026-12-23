# Unisson — La Fabrique à tubes

Jeu musical francophone et arabophone pour 2 à 30 équipes, avec une tablette ou un téléphone par équipe. Le grand écran pilote les étapes. Le nom du dépôt est `Unison` et le projet Vercel s’appelle `unisson-game`.

| Vue | Rôle |
| --- | --- |
| [Grand écran](https://unisson-game.vercel.app/ecran) | Sound Check, inscriptions, roulette, questions, concert, vote et Music Awards |
| [Tablette](https://unisson-game.vercel.app/jouer) | Nom, effectif, avatar, missions, création, réactions et note de 0 à 10 |
| [Régie](https://unisson-game.vercel.app/regie) | Suivi des connexions, de la file et des votes, nombre d’équipes attendues, durée par question |

Le grand écran et la régie demandent le code d’animation. Les deux vues permettent de réinitialiser la salle après confirmation. Une remise à zéro concerne toutes les équipes.

## Lancement de la roulette

Dans la régie, **Équipes attendues** accepte un nombre de 2 à 30 ou peut rester vide. Ce nombre sert à prévenir l’animateur en cas d’absences. Les inscriptions restent possibles jusqu’à 30 équipes. L’effectif de chaque équipe est toujours renseigné à l’inscription et le total reste visible en régie.

Deux équipes inscrites et connectées sont nécessaires pour lancer la roulette. Au premier lancement, la salle demande confirmation s’il manque au moins deux équipes et au moins 25 % des équipes prévues. Pour 10 équipes prévues, 8 connectées suffisent à démarrer directement. Avec 3 connectées, l’animateur choisit entre **Attendre** et **Lancer quand même**. La même vérification s’applique au tirage automatique depuis les inscriptions. Une tablette déconnectée garde son inscription et revient dans le tirage suivant après reconnexion si elle n’est pas encore passée.

## Déroulé

1. Afficher le grand écran et faire scanner le QR code par une tablette par équipe. Le DJ accueille les joueurs avec un message d’attente jusqu’au signal de l’animateur. Si les inscriptions sont déjà ouvertes, **Commandes animateur → Retour au lancement** permet de rejouer l’intro en gardant les équipes inscrites.
2. Appuyer sur **Commencer**. Le DJ lance le Sound Check de Casablanca. Les équipes tapent quatre fois en rythme pour faire monter la musique. L’animateur décide quand ouvrir les inscriptions, même si la jauge n’est pas pleine.
3. Chaque équipe choisit son nom, son effectif et un avatar. Le lecteur dessine la pochette localement à partir du nom, de l’avatar et du style musical. Aucune photo ni génération d’image externe n’est nécessaire.
4. La roulette tire une équipe à la fois parmi les équipes encore en lice et connectées. Elle affiche leurs portraits jusqu’à 12 équipes, puis des numéros associés à un répertoire de noms. L’animateur peut aussi attribuer les contraintes des équipes restantes en une fois.
5. Les autres équipes ont par défaut 30 secondes par question. Elles choisissent le style musical, proposent une phrase imposée puis votent pour le français ou l’arabe. Chaque tablette peut personnaliser l’une des quatre suggestions aléatoires ou saisir sa propre phrase. Le tirage se fait parmi les envois. Pendant chaque vote, l’équipe sélectionnée répond à une question sur son meilleur souvenir dans l’entreprise, un moment drôle au travail, puis ce qu’elle aime dans cette entreprise. Ses réponses sont privées et s’enregistrent automatiquement dans son brouillon.
6. En studio, chaque équipe complète ses idées ou saisit ses paroles. Elle vérifie le titre, les deux couplets et le refrain avant de valider une seule fois. La rédaction passe par Vercel AI Gateway avec un second modèle en cas d’échec. Le serveur demande ensuite une chanson à Suno via Kie. Unisson privilégie une prise complète. Si toutes les prises valides sont plus courtes, le jeu conserve une chanson à sa durée naturelle.
7. Lancer les titres prêts depuis le grand écran. La diffusion est limitée à une minute. Les basses pilotent les enceintes et l’éclairage. Les paroles suivent les repères du morceau ou, à défaut, une estimation. Pendant l’écoute, chaque équipe peut envoyer chaque réaction une fois. Le grand écran affiche les icônes et les compteurs reçus ensemble, avec une brève vibration de la scène. La réduction des animations conserve les compteurs et désactive les vibrations. L’animateur ouvre et ferme le vote de 0 à 10 sans limite de temps.
8. Lancer les **Unisson Music Awards**. L’animateur déclenche chaque place. Le bronze (3,5 s), l’argent (4 s) et le grand prix (5,2 s) ont chacun un roulement et une fanfare. La révélation du nom et de la note se fait automatiquement au terme du roulement. Les ex æquo partagent la même marche et les places sans équipe sont ignorées. Les prix spéciaux issus des réactions apparaissent dans le classement final sans modifier les moyennes. Le prix du featuring crédite aussi l’équipe qui a proposé la phrase.

**Quand une équipe manque d’inspiration.** Une ligne ou quelques mots suffisent. Unisson s’appuie sur les anecdotes, le nom, le style et la phrase imposée pour étoffer les couplets et le refrain. Le rap reçoit davantage de texte pour tenir compte du débit. Si les deux services de rédaction échouent, une bibliothèque de scènes locales complète le brouillon. « Préparer les paroles » reste une prévisualisation. Après « Valider et générer », toute complétion nécessaire enchaîne sur la mise en musique avec le même rang dans la file. Aucune nouvelle génération musicale automatique si le fichier reçu dure moins d’une minute.

Sur chaque marche révélée, **Écouter leur chanson** relance la chanson avec les paroles. En cas d’égalité, choisir l’équipe dans la liste. **Retour au podium** ou la fin du morceau ramène à la même place, sans rouvrir les votes ni modifier les scores.

## Pendant le direct

- Laisser le grand écran connecté. Les demandes restent enregistrées dans Supabase. Les consultations de la salle déclenchent le traitement en arrière-plan. Si tous les écrans sont fermés, le suivi reprend à la prochaine connexion.
- Les demandes musicales partent dans l’ordre de validation, par lots de deux au maximum. Lorsqu’un duo est lancé, les deux tâches doivent se terminer avant le prochain départ. La durée dépend de Kie. Vérifier les crédits pour la musique avant la séance.
- Si Kie refuse une génération musicale faute de crédits, les nouveaux départs sont suspendus. Après recharge, utiliser **Reprendre la file** dans la régie. Les équipes conservent leur place. Les morceaux déjà acceptés sont suivis via leur identifiant sans nouvel envoi. Les demandes refusées avant cette mise à jour doivent être relancées depuis la tablette après recharge.
- La régie indique les demandes en attente, en cours et en erreur. Si un envoi payant n’a pas été confirmé, vérifier d’abord l’historique Kie avant de déverrouiller la demande. Une nouvelle tentative peut entraîner une nouvelle facturation.
- La première interaction avec le grand écran autorise la musique d’ambiance. Utiliser **Musique** pour la lancer ou la couper et ajuster son volume. Elle s’interrompt pendant la diffusion d’un titre. **FX** active ou coupe les bruitages, y compris le roulement du podium. Les bruitages du grand écran sont actifs par défaut.

## Installation et tests

Utiliser Node.js 24 et npm depuis la racine du dépôt.

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

Les tests utilisent une salle en mémoire et des fournisseurs simulés, sans identifiants. Ils vérifient notamment 30 validations simultanées, les doubles clics, le retrait des anciennes routes photo, les trois révélations et le parcours du Sound Check aux Awards. La suite navigateur vérifie la reprise d’un brouillon, la musique et le cadrage de la scène sur six formats, ainsi que les tirages et la position du pointeur aux formats 1280 × 720, 1920 × 1080 et 1024 × 768. Définir `CHROMIUM` pour choisir un autre exécutable et `UNISSON_SHOTS` pour changer le répertoire des captures. Pour lancer l’application complète en développement, utiliser `vercel dev` avec un stockage de test séparé de la salle de production. Une vraie génération peut consommer des crédits.

## Serveur et stockage

`vercel.json` expose les pages de `public/` et redirige les appels `/api/live/*` vers `api/unisson.mjs`. La logique de salle est dans `lib/room.mjs`. Les lectures simultanées sur une instance partagent un instantané pendant au plus 550 ms. Chaque réponse est filtrée selon l’identité. Les écritures groupées conservent le contrôle de révision en base.

Configurer exclusivement sur le serveur les variables suivantes.

| Variable | Usage |
| --- | --- |
| `LIVE_HOST_CODE` | Accès de l’animateur et de la régie |
| `SUPABASE_URL` | Origine HTTPS du projet Supabase |
| `UNISSON_DATA_TOKEN` | Jeton privé du service de données |
| `KIE_API_KEY` | Génération musicale uniquement |
| `AI_GATEWAY_API_KEY` | Facultative si Vercel fournit le jeton OIDC pour les paroles |

Pour un nouveau stockage, appliquer `supabase/migrations/unisson_live_storage.sql`. Le schéma privé conserve la salle, les médias et l’empreinte d’accès. Générer un jeton aléatoire de 32 octets en base64url sans remplissage, puis placer uniquement son empreinte SHA-256 hexadécimale dans `unisson_game.settings` à l’identifiant 1. La fonction Edge `supabase/functions/unisson-data` vérifie elle-même le jeton transmis par le serveur et utilise `SUPABASE_DB_URL`. La passerelle de cette fonction doit accepter cette authentification personnalisée. Conserver les clés, les exports de salle et toutes les données des joueurs hors du dépôt.

## Ressources

Le dépôt inclut les illustrations, la boucle musicale originale et les polices Bricolage Grotesque, Manrope et Alexandria accompagnées de leurs licences. Les trois indicatifs originaux du podium ont été produits avec FluidSynth et les instruments de TimGM6mb. La banque sonore elle-même n’est pas distribuée. Le QR fourni pointe vers le domaine de production. Le remplacer pour une autre adresse.

Les pistes et clips Envato sont livrés séparément dans le déploiement autorisé du jeu. Pour une autre installation, utiliser des médias disposant des droits nécessaires aux emplacements suivants.

- `public/loops/` contient `disco.mp4`, `equalizer.mp4`, `floating-notes.mp4`, `neon-bounce.mp4` et `sparkling-wave.mp4`.
- `public/live-sfx/` contient `click.mp3`, `open.mp3` et `reveal.mp3`.

Sans ces fichiers, le décor reste à l’écran et Web Audio prend le relais pour les bruitages.
