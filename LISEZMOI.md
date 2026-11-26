# ApiMorpho — version téléphone (iPhone et Android)

Appli web : tout le calcul (19 points, classement, verdict) se fait sur le téléphone, aucune photo n'est envoyée.

## Contenu

- `index.html` : l'appli (colonies, photos, éditeur de points, verdict).
- `moteur.js` : le moteur d'ApiMorpho porté en JavaScript (mêmes résultats que la version PC 1.01).
- `travailleur.js` : fait tourner le réseau de points (ONNX Runtime Web, dossier `ort\`) sans bloquer l'écran.
- `modeles\` : `classifieur.json`, `cadrage.json`, le réseau de points en deux morceaux (`points_affine-1.bin`, `points_affine-2.bin`, moins de 25 Mo chacun pour passer chez tous les hébergeurs) et `modele.json`, qui dit comment les recoller.
- `manifest.json`, `sw.js`, `ressources\` : icône, écran d'accueil et fonctionnement hors ligne.

## La rendre installable (« Ajouter à l'écran d'accueil »)

Il faut mettre ce dossier tel quel sur un site en **https**. OneDrive ne convient pas : il stocke les fichiers mais ne les sert pas comme un site web.

- **GitHub Pages** (gratuit) : créer un compte sur github.com, un dépôt public, « Add file → Upload files », glisser le **contenu** de ce dossier, puis Settings → Pages → Branch « main » → Save. L'adresse est du type `https://<nom>.github.io/<dépôt>/`.
- ou un sous-dossier du site de L'Abeille Namuroise (par exemple `/apimorpho/`).

Le site est public : toute personne qui a l'adresse peut l'utiliser (les photos restent sur chaque téléphone).

Sur le téléphone, ouvrir l'adresse puis :
- **iPhone (Safari)** : bouton Partager → « Sur l'écran d'accueil » ;
- **Android (Chrome)** : menu ⋮ → « Installer l'application » ou « Ajouter à l'écran d'accueil ».

Après une mise à jour des fichiers, changer `VERSION` dans `sw.js` pour que les téléphones rechargent l'appli.

## Remarques

- Le premier lancement télécharge environ 43 Mo (réseau de points + moteur), une seule fois.
- Ouvrir `index.html` directement depuis le disque (`file://`) ne marche pas : il faut un serveur web.
- L'essai publié dans Claude utilise le même code, avec le modèle découpé en morceaux de texte (contrainte de l'hébergement Claude).

© 2026 L'Abeille Namuroise — https://www.labeillenamuroise.be/
