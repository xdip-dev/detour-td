<p align="center"><img src="public/detour-logo.svg" alt="" width="240"></p>

# Detour TD

Tower defense solo dans le navigateur : construisez un labyrinthe de murs et de tours sur une carte générée à partir d’une seed, et faites durer le trajet des monstres le plus longtemps possible.

## Lancer le jeu

```sh
npm ci
npm run dev
```

Prérequis : Node.js 22.12+, 24 ou 26+. Ouvrez l’adresse affichée par Vite, généralement [localhost:5173](http://localhost:5173).

### Démarrer sur une vague précise

En mode dev uniquement, l’URL peut placer la partie juste avant une vague, carte vide et avec tout l’or gagné jusque-là : [`?seed=S54&tier=2&wave=3`](http://localhost:5173/?seed=S54&tier=2&wave=3). Ajoutez `&lives=60` pour choisir les vies. Ces parties ne sont pas envoyées à la télémétrie.

## Tutoriel

À la première visite, un mini-niveau d’une trentaine de secondes passe avant la partie : regarder le trajet, poser une tour, poser un mur, lancer un seul monstre, qui meurt deux fois puis sort (+2 −1 = +1 vie). « Passer » le quitte à tout moment et le bouton « ? » le relance, sans rien changer à la partie en cours. Deux conseils suivent, une fois chacun : améliorer une tour après une vague, puis le Shop dès qu’il sert. Le navigateur retient ce qui a été vu.

Pour tout revoir comme à la première visite, ajoutez `?tuto` à l’adresse : [localhost:5173/?tuto](http://localhost:5173/?tuto).

La carte, la tour et la vague du mini-niveau sont dans `TUTORIAL` (`src/game/config.ts`) ; les cases proposées pour le mur sont calculées à partir des règles. `tests/tutorial.test.ts` rejoue la leçon et échoue si un changement d’équilibrage ou de génération la casse.

## Sauvegarde

La partie en cours est sauvegardée dans le navigateur, une par seed : à chaque action, à la fin de chaque vague et à la fermeture de la page. En revenant sur la seed, le jeu propose de la reprendre, même en plein combat. Une défaite ou « Rejouer la seed » l’efface.

La sauvegarde repose sur les actions du joueur. La charger les rejoue avec les règles actuelles : modifier l’or ou le palier dans le stockage ne donne rien, et un changement d’équilibrage qui aurait changé la partie la rend impossible à reprendre.

Si le joueur a accepté les statistiques, elle garde aussi l’identifiant de sa partie. Dans PostHog, une partie reprise continue ainsi sous le même `game_id`, après un événement `game_resumed`.

## Vérification

```sh
npm test           # tests headless de la simulation et de la génération
npm run test:e2e   # un parcours de joueur dans Chrome, sans fenêtre
npm run build      # TypeScript strict et build de production dans dist/
```

## Structure

- `src/game` : simulation déterministe, sans dépendance au navigateur
- `src/rendering` : affichage Phaser
- `src/ui` : interface React ; textes français et anglais dans `src/ui/i18n`
