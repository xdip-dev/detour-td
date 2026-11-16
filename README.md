# Dynamic TD

Prototype jouable du **jalon 1 : moteur de labyrinthe**. Le [brief du projet](docs/PROJECT_BRIEF.md) décrit les jalons suivants et la vision d’ensemble.

```sh
npm ci
npm run dev
```

Prérequis : Node.js 22.12+ (branche 22), 24 ou 26+. Ouvrez l’adresse affichée par Vite, généralement [localhost:5173](http://localhost:5173).

1. Saisissez une seed puis choisissez **Générer la carte**, ou utilisez le bouton aléatoire. Le bouton de lien partage la seed et la version du générateur.
2. Posez ou retirez des murs. Le tracé et sa longueur se mettent à jour ; un mur qui coupe le trajet ou coince un monstre est refusé. Les murs posés font partie de la partie en cours et ne sont pas inclus dans le lien.
3. Lancez des monstres et suivez leur passage aux balises 1, 2 et 3. Vous pouvez mettre le déplacement en pause et continuer à modifier le labyrinthe.

Le prototype tourne entièrement dans le navigateur. La taille initiale de **24 × 18** est un réglage de départ dans [config.ts](src/game/config.ts). La portée des tours reste un choix à tester au moment d’ajouter le combat.

```sh
npm test        # génération, checkpoints, modifications du trajet
npm run build   # types et build de production dans dist/
```
