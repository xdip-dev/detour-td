# Dynamic TD

Prototype solo jouable : construire un labyrinthe, survivre à **sept vagues** et infliger des dégâts utiles. Le [PRD solo](docs/PRD_SOLO_5_WAVES.md) définit l’incrément de base, complété par le [PRD vies et réapparition](docs/PRD_VIES_REAPPARITION.md) ; le [brief](docs/PROJECT_BRIEF.md) conserve la vision d’ensemble.

```sh
npm ci
npm run dev
```

Prérequis : Node.js 22.12+ (branche 22), 24 ou 26+. Ouvrez l’adresse affichée par Vite, généralement [localhost:5173](http://localhost:5173).

1. Choisissez une seed ou utilisez le bouton aléatoire. Le générateur v2 place de 3 à 6 balises selon la seed, à au moins 3 déplacements horizontaux ou verticaux les unes des autres. Le lien partage la seed et la version du générateur.
2. En préparation, placez des murs et les quatre types de tours, dans la limite de **15 murs et 5 tours** sur la carte (compteurs dans le panneau). Le trajet doit traverser toutes les balises dans l’ordre. Survolez pour inspecter les portées ; flèches et Entrée permettent aussi de construire. Clic droit retire une construction. Sélectionnez une construction pour l’inspecter : **Déplacer** la pose gratuitement sur une autre case libre (Échap annule ; une tour garde ses améliorations et le déplacement ne compte pas dans la limite), **Vendre**/**Retirer** la rembourse, et une tour peut être **améliorée** (voir plus bas).
3. Consultez la composition, puis lancez chaque vague manuellement. Toute construction, vente, déplacement ou démolition de ruine est verrouillé pendant le combat, même en pause ou entre deux apparitions ; seules les améliorations de tours restent possibles. La pause, le tracé, l’inspection et la vitesse ×1/×2/×5/×10 restent disponibles.
4. Entre les vagues, dépensez les gains et réorganisez le labyrinthe. Un monstre ne meurt jamais vraiment : chaque élimination rend **les vies du monstre** (1 par défaut, 3 pour une brute, 10 pour le boss) et il réapparaît aussitôt au même endroit, **25 % plus résistant** à chaque élimination (PV max × 1,25, arrondi au supérieur, cumulatif), sans ralentissement (l’excès de dégâts est perdu, et il ne peut plus être touché avant le pas suivant). Chaque monstre qui atteint la sortie coûte **autant de vies** puis disparaît ; la vague se termine quand tous sont sortis. Bilan d’une vague = vies des éliminations − vies des monstres de la vague. Dans un même pas, les sorties sont appliquées avant les éliminations : à zéro vie, la défaite arrête immédiatement le combat. Survivre à la septième vague (le boss) donne la victoire.
5. Chaque fin de vague affiche son bilan (« Vague 3 : 14 éliminations, 10 sorties, +4 vies »). Le bilan final présente les vies restantes, gagnées et perdues, les éliminations, les dégâts utiles et les vagues terminées. **Rejouer la même seed** (ou **Recommencer la partie** en combat) restaure le terrain d’origine, ruines comprises, 30 or et 20 vies, retire les constructions et remet tous les compteurs à zéro. La première vague attend votre lancement.

## Économie et score

Départ : 30 or, 20 vies, sans plafond. Mur : coût 1, remboursement intégral. Tour : coût 10, revendue 10 or (prix de base intégral ; les améliorations ne sont pas remboursées). Déplacer un mur ou une tour est gratuit. Dans le **Shop**, démolir une ruine coûte 20 or, sans remboursement. Les éliminations ne rapportent pas d’or ; chaque vague entièrement résolue avec des vies rapporte 25 or (valeur provisoire), une seule fois.

Le score vaut **1 point par PV réellement retiré** : infliger 20 dégâts à une cible à 3 PV rapporte 3 points. Chaque vie de monstre entamée compte, réapparitions comprises. Le trajet, les ralentissements, l’or et les éliminations n’ajoutent aucun bonus.

## Paliers et shop

Survivre à la dernière vague termine le **palier** en cours. Le joueur peut alors **continuer au palier suivant** (ou rejouer la seed) : les mêmes vagues reviennent dans le même ordre, avec des monstres plus résistants. Il n’y a pas de dernier palier. Au palier n, chaque monstre démarre avec ses PV × 1,33ⁿ⁻¹ (arrondi au supérieur, cumulatif : ×1,33, ×1,77, ×2,35…), et ses réapparitions grandissent à partir de ces PV. Constructions, améliorations, ruines démolies, or et vies sont conservés d’un palier à l’autre ; une défaite termine la partie, quel que soit le palier.

Le **Shop** (onglet à côté de Construction) est ouvert entre les vagues :

- **Démolir une ruine** : 20 or, sans limite.
- **Emplacement de tour** : 80 or, +1 à la limite de tours pour le reste de la partie. Un seul par palier : chaque palier remet le stock à 1, sans cumul (ne rien acheter au palier 1 ne donne pas 2 emplacements au palier 2).

Rien n’est sauvegardé : recommencer ramène au palier 1, sans emplacement acheté.

## Améliorations des tours

Chaque tour a deux pistes indépendantes, sans plafond : **Dégâts** (+1 par niveau) et **Cadence** (+20 % de tirs/s par niveau, par rapport à la cadence de base). Le niveau n (à partir de 0) d’une piste coûte ⌈8 × 1,5ⁿ⌉ or : 8, 12, 18, 27, 41… La portée ne change pas. Les améliorations s’achètent en préparation comme pendant une vague, et sont perdues à la vente.

## Première configuration d’équilibrage

Toutes les valeurs sont centralisées dans [config.ts](src/game/config.ts), à ajuster après les tests personnels.

| Tour | Portée (cases) | Dégâts | Tirs/s | Rôle |
| --- | ---: | ---: | ---: | --- |
| Tir précis (`long`) | 5 | 1 | 3 | Monocible, longue couverture |
| Multishot (`dual`) | 4 | 3 par cible | 1 | Deux cibles distinctes |
| Gel (`freeze`) | 3 | 1 | 1 | Vitesse −35 % pendant 2 s, durée rafraîchie sans cumul |
| Explosion (`short`) | 1,5 | 3 par victime | 1,5 | Explosion centrée sur la tour, sans limite de victimes dans sa portée |

| Famille | PV | Vitesse (cases/s) | Vies (élimination / sortie) |
| --- | ---: | ---: | ---: |
| Standard | 18 | 2 | 1 |
| Rapide | 12 | 3,5 | 1 |
| Lourd | 50 | 1,2 | 1 |
| Brute | 100 | 2 | 3 |
| Boss | 500 | 1,2 | 10 |

| Vague | Composition | Apparitions |
| --- | --- | --- |
| 1 | 8 standards | Toutes les 1,2 s |
| 2 | 12 rapides | Toutes les 0,8 s |
| 3 | 10 lourds | Toutes les 1,5 s |
| 4 | 24 standards | Toutes les 0,3 s |
| 5 | 12 de chaque famille | Standard → rapide → lourd, toutes les 0,4 s |
| 6 | 3 brutes | Toutes les 2 s |
| 7 | 1 boss | Unique |

Le premier ennemi apparaît au premier pas de chaque vague. Le calendrier est exprimé en ticks entiers, indépendant des ralentissements. La simulation avance à 30 pas/s ; ×2, ×5 et ×10 multiplient le nombre de pas exécutés sans changer leur durée. Les ennemis ralentis ont un halo bleu, les explosions un disque orange, les éliminations un petit anneau pâle avec un « +1 » qui monte (le monstre réapparu clignote en blanc), et les sorties un cadre rouge avec « −1 ».

Tout reste en mémoire dans le navigateur : aucun score sauvegardé, historique, compte, serveur ou classement. La durée visée de 6 à 10 minutes et l’équilibre entre compositions restent à confirmer par des parties personnelles. Le playtest scripté sur LIME-019 finit avec 125 vies (195 éliminations, 90 sorties) : à surveiller, une bonne défense accumule beaucoup de vies.

## Vérification

```sh
npm test        # génération (2 000 seeds), navigation, économie, combat, états et déterminisme
npm run build   # TypeScript strict et build de production dans dist/
```

La simulation dans `src/game` ne dépend ni de React, ni de Phaser, ni du navigateur. Phaser affiche la carte et les effets dans `src/rendering` ; React gère les commandes dans `src/ui`.
