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

## Vérification

```sh
npm test        # tests headless de la simulation et de la génération
npm run build   # TypeScript strict et build de production dans dist/
```

## Structure

- `src/game` : simulation déterministe, sans dépendance au navigateur
- `src/rendering` : affichage Phaser
- `src/ui` : interface React ; textes français et anglais dans `src/ui/i18n`
