# Dynamic TD

Prototype solo jouable : construire un labyrinthe, survivre à **cinq vagues** et infliger des dégâts utiles. Le [PRD livré](docs/PRD_SOLO_5_WAVES.md) définit cet incrément ; le [brief](docs/PROJECT_BRIEF.md) conserve la vision d’ensemble.

```sh
npm ci
npm run dev
```

Prérequis : Node.js 22.12+ (branche 22), 24 ou 26+. Ouvrez l’adresse affichée par Vite, généralement [localhost:5173](http://localhost:5173).

1. Choisissez une seed ou utilisez le bouton aléatoire. Le générateur v2 place de 3 à 6 balises selon la seed, à au moins 3 déplacements horizontaux ou verticaux les unes des autres. Le lien partage la seed et la version du générateur.
2. En préparation, placez des murs et les quatre types de tours. Le trajet doit traverser toutes les balises dans l’ordre. Survolez pour inspecter les portées ; flèches et Entrée permettent aussi de construire. Clic droit retire une construction.
3. Consultez la composition, puis lancez chaque vague manuellement. Toute construction, vente ou destruction de rocher est verrouillée pendant le combat, même en pause ou entre deux apparitions. La pause, le tracé, l’inspection et la vitesse ×1/×2 restent disponibles.
4. Entre les vagues, dépensez les gains et réorganisez le labyrinthe. Chaque fuite coûte une vie, quelle que soit la famille. À zéro vie, la défaite arrête immédiatement le combat. Survivre à la cinquième vague donne la victoire.
5. Le bilan présente les dégâts utiles, éliminations, échappés, vies et vagues terminées. **Rejouer la même seed** (ou **Recommencer la partie** en combat) restaure le terrain d’origine, rochers compris, 50 or et 10 vies, retire les constructions et remet tous les compteurs à zéro. La première vague attend votre lancement.

## Économie et score

Départ : 50 or, 10 vies. Mur : coût 1, remboursement intégral. Tour : coût 10, vente à 75 % arrondie au supérieur (8 or). Dans **Skill**, casser un rocher coûte 20 or, sans remboursement. Chaque élimination rapporte 1 or ; chaque vague entièrement résolue avec des vies rapporte 10 or, une seule fois.

Le score vaut **1 point par PV réellement retiré** : infliger 20 dégâts à une cible à 3 PV rapporte 3 points. Les dégâts aux ennemis qui s’échappent restent comptés. Le trajet, les ralentissements, l’or et les éliminations n’ajoutent aucun bonus.

## Première configuration d’équilibrage

Toutes les valeurs sont centralisées dans [config.ts](src/game/config.ts), à ajuster après les tests personnels.

| Tour | Portée (cases) | Dégâts | Tirs/s | Rôle |
| --- | ---: | ---: | ---: | --- |
| Tir précis (`long`) | 8 | 1 | 3 | Monocible, longue couverture |
| Multishot (`dual`) | 4 | 3 par cible | 1 | Deux cibles distinctes |
| Gel (`freeze`) | 3 | 1 | 1 | Vitesse −35 % pendant 2 s, durée rafraîchie sans cumul |
| Explosion (`short`) | 1,5 | 3 par victime | 1,5 | Explosion centrée sur la tour, sans limite de victimes dans sa portée |

| Famille | PV | Vitesse (cases/s) |
| --- | ---: | ---: |
| Standard | 12 | 2 |
| Rapide | 8 | 3,5 |
| Lourd | 35 | 1,2 |

| Vague | Composition | Apparitions |
| --- | --- | --- |
| 1 | 8 standards | Toutes les 1,2 s |
| 2 | 12 rapides | Toutes les 0,8 s |
| 3 | 10 lourds | Toutes les 1,5 s |
| 4 | 24 standards | Toutes les 0,3 s |
| 5 | 12 de chaque famille | Standard → rapide → lourd, toutes les 0,4 s |

Le premier ennemi apparaît au premier pas de chaque vague. Le calendrier est exprimé en ticks entiers, indépendant des ralentissements. La simulation avance à 30 pas/s ; ×2 double le nombre de pas exécutés sans changer leur durée. Les ennemis ralentis ont un halo bleu, les explosions un disque orange, les éliminations une croix verte et les fuites un cadre rouge à la sortie.

Tout reste en mémoire dans le navigateur : aucun score sauvegardé, historique, compte, serveur ou classement. La durée visée de 6 à 10 minutes et l’équilibre entre compositions restent à confirmer par des parties personnelles.

## Vérification

```sh
npm test        # génération (2 000 seeds), navigation, économie, combat, états et déterminisme
npm run build   # TypeScript strict et build de production dans dist/
```

La simulation dans `src/game` ne dépend ni de React, ni de Phaser, ni du navigateur. Phaser affiche la carte et les effets dans `src/rendering` ; React gère les commandes dans `src/ui`.
