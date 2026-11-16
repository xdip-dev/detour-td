# Dynamic TD

Prototype jouable avec labyrinthe procédural, tours et trois vagues de monstres. Le [brief du projet](docs/PROJECT_BRIEF.md) décrit la vision d’ensemble.

```sh
npm ci
npm run dev
```

Prérequis : Node.js 22.12+ (branche 22), 24 ou 26+. Ouvrez l’adresse affichée par Vite, généralement [localhost:5173](http://localhost:5173).

1. Saisissez une seed puis choisissez **Générer la carte**, ou utilisez le bouton aléatoire. Le bouton de lien partage la seed et la version du générateur.
2. Placez des tours ou des murs pour détourner le trajet. Survolez une case pour voir la portée d’une tour. La carte refuse toute construction qui coupe le trajet ou coince un monstre.
3. Lancez les trois vagues une à une. Vous pouvez modifier le labyrinthe pendant une vague, mettre le jeu en pause et suivre les monstres éliminés ou arrivés à la sortie. Pour repartir de zéro sur la même seed, générez à nouveau la carte.

Une tour coûte 10 pièces et un mur coûte 1 pièce. Retirer un mur rend 1 pièce. Retirer une tour rend 75 % de son prix, arrondi à l’entier supérieur (8 pièces). Dans **Skill**, sélectionnez **Casser un rocher** puis ciblez un rocher sur la carte pour libérer sa case pour 20 pièces. L’outil se désactive après chaque utilisation réussie. Vous gagnez 1 pièce par monstre éliminé et 10 à la fin de chaque vague. **Relancer** conserve l’état de la carte et votre or, et les vagues rejouées rapportent de l’or.

Le prototype tourne entièrement dans le navigateur. La taille de la carte, l’économie, les statistiques des unités et la composition des vagues se règlent dans [config.ts](src/game/config.ts).

```sh
npm test        # génération, navigation, combat et vagues
npm run build   # types et build de production dans dist/
```
