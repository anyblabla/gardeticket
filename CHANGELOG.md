# Changelog

## [2.21-dev] - En cours

### Ajouté
- *Aucune nouvelle fonctionnalité pour l'instant.*

## [2.20] - 2026-12-25

### Ajouté
- **Lecture automatique (OCR)** : bouton *Lire (OCR)* dans la barre d'outils des photos (Tesseract.js chargé à la demande, traitement local dans le navigateur) pour préremplir la date, le montant total, le magasin et la ville déjà connus, ainsi que les infos carburant.
- **Duplication de ticket** : bouton *Dupliquer* dans la fiche d'un ticket pour préremplir rapidement un nouveau plein, ticket de courses ou garantie (date du jour, sans photo).
- **Coût au kilomètre (€/km)** : affichage du coût par km sur chaque plein calculable et de la moyenne dans les *Stats* carburant.

### Modifié
- **Mode d'emploi (`aide.html`)** : ajout d'une section complète dédiée à l'OCR (fonctionnement, champs détectés, limites et conseils) au tutoiement et placée avant *Code source et auto-hébergement*.
- **Notes de version** : suppression du doublon du lien *Soutenir* (déjà listé en `v2.19.2`).

### Corrigé
- **OCR** : correspondance stricte par mot entier pour les magasins et villes connus (fini les faux positifs comme *Action* sur un ticket *Lidl*), suppression du repli code postal qui inventait des villes illisibles, assouplissement des séparateurs de date (espaces/virgules) et effacement du bandeau `#ocr-status` à la réinitialisation ou à l'ouverture d'un autre ticket.

## [2.19.2] - 2026-12-25

### Ajouté
- **Lien « Soutenir »** : accès direct vers la page de dons (`https://blablalinux.be/soutenir/`) dans le menu `☰ Menu` et dans le pied de page de l'application et du mode d'emploi.

### Technique
- Mise à jour de `APP_VERSION` (`2.19.2`), des paramètres de cache `?v=2.19.2` et du cache PWA dans `app/sw.js`.

## [2.19] - 2026-12-22

### Ajouté
- **Nouvel espace « Carburant »** : 3e onglet dédié aux pleins (`type: 'fuel'`), isolé des garanties et des courses, avec type de carburant (`SP95-E10`, `SP98`, `Diesel B7`, `GPL`, `E85`, `Électrique kWh`), volume (L/kWh), prix unitaire (3 décimales) et kilométrage au compteur.
- **Calcul de consommation (L/100 km)** : estimation automatique entre deux pleins consécutifs avec kilométrage et volume (pastille sur chaque carte, distance parcourue et consommation moyenne dans les *Stats* carburant).
- **Calcul automatique** : saisie de 2 valeurs parmi *Montant total*, *Litres* et *Prix / L* pour remplir automatiquement la 3e.
- **Statistiques & Export CSV carburant** : onglet dédié dans `#modal-stats` (total, volume, prix moyen pondéré / L, moyenne mensuelle, dépenses par mois et par station) et export CSV complet.
- **Budget mensuel & nettoyage** : navigation mois par mois et nettoyage des pleins de plus de 3 mois.

### Modifié
- **Onglets mobile** : passage à une grille 3 colonnes compacte adaptée aux écrans `375 px` / `440 px` sans débordement horizontal.
- Incrémentation du cache Service Worker (`gardeticket-v45`).

## [2.18] - 2026-12-22

### Modifié
- **Courses** : icône 🛒 affichée uniformément sur tous les tickets de courses (photo, PNG ou PDF) pour une liste plus cohérente.
- **Thème** : bordures gauches de la carte *Budget du mois* et des tickets de courses assorties à la couleur principale du thème actif (`--primary`).
- Incrémentation du cache Service Worker (`gardeticket-v40`).

## [2.17] - 2026-12-20

### Ajouté
- **Tickets professionnels** : case à cocher *💼 Ticket professionnel* dans le formulaire (garanties et courses), badge *💼 Pro* sur les cartes et dans la fiche détail, barre de filtre *Tous / Perso / Pro* (affichée uniquement lorsqu'au moins un ticket pro existe), mention *dont X € pro* dans les *Stats* et colonne *Pro* (*Oui* / *Non*) dans l'export CSV.
- **Image Docker de test (`:dev`)** : publication automatique d'une image multi-architecture `:dev` sur GHCR et Gitea lors des push sur la branche `dev`.

### Modifié
- **En-tête allégé (`Stats` + `Menu`)** : regroupement de *Mode d'emploi*, *Thème*, *Nouveautés* et *À venir* dans un menu déroulant `☰ Menu` (la pastille de mise à jour reste visible sur le bouton).
- **Palette de couleurs** : fermeture automatique du sélecteur de thème après choix d'une couleur, clic à l'extérieur ou touche *Échap*.
- **GitHub Actions** : mise à jour des actions de build Docker pour Node.js 24 (`checkout@v7`, `setup-qemu-action@v4`, `setup-buildx-action@v4`, `login-action@v4`, `build-push-action@v7`).
- Mise à jour du mode d'emploi (`aide.html`), des notes de version, du `README.md` et incrémentation du cache Service Worker (`gardeticket-v39`).

## [2.16] - 2026-12-19
### Ajouté
- **Délai de rappel agenda personnalisable** : choix entre 15, 30 ou 60 jours avant la fin de garantie directement à côté du bouton *Rappel agenda* (mémorisé localement).
- **Export CSV des dépenses** : bouton *Export CSV* dans la fenêtre *Stats* pour exporter les garanties ou les tickets de courses au format `.csv` (UTF-8 avec BOM, séparateur `;`, compatible Excel et LibreOffice Calc).

### Modifié
- Mise à jour du mode d'emploi (`aide.html`), des notes de version et de la feuille de route (`#modal-roadmap`).
- Incrémentation du cache Service Worker (`gardeticket-v38`).

## [2.15] - 2026-12-05

### Corrigé
- Conservation des lettres accentuées (normalisation NFD sans diacritiques) dans les noms de fichiers exportés (`dossier-decapeur_thermique.pdf`, rappels `.ics`, partage natif).

### Ajouté
- **Export PDF récapitulatif prêt pour le SAV (`📄 Dossier PDF`)** : génération 100 % locale (sans dépendance externe, fonctionnelle hors ligne) d'un document A4 aux couleurs du thème actif regroupant les informations de garantie, le numéro de série et l'ensemble des justificatifs du ticket.

## [2.13] - 2026-12-05

### Ajouté
- **Tickets multi-pages (jusqu'à 6 pages par achat)** : possibilité d'associer plusieurs photos ou factures PDF à un même ticket (ex. ticket de caisse + certificat d'extension de garantie), avec bande de vignettes dans le formulaire, recadrage/rotation indépendant par page, navigation `Page X / Y` dans la fiche détail et le zoom plein écran, pastille `📑 X pages` dans la liste et partage groupé de toutes les pages.

# Changelog — GardeTicket

Toutes les évolutions notables de **GardeTicket** sont listées dans ce fichier.

## [2.12] - 2026-11-30

### Ajouté
- **Catégories de garanties :** attribution d’une catégorie parmi 7 familles prédéfinies (*Électroménager*, *Informatique & High-Tech*, *Bricolage & Jardin*, *Auto & Moto*, *Maison & Mobilier*, *Sport & Loisirs*, *Autre*) lors de la création ou de l’édition d’un ticket de garantie (avec repli rétrocompatible *Non classé* pour les anciens tickets).
- **Filtre par catégorie :** menu déroulant dédié dans l’espace *Garanties* avec compteurs dynamiques combinable avec la recherche texte et les filtres de statut.
- **Statistiques par catégorie :** nouvelle section *Répartition par catégorie* dans la modale *Stats* des garanties.

### Corrigé
- **Interface mobile :** alignement bord à bord des pastilles de filtre sur petits écrans (`375 px`) sans barre de défilement horizontale.

## [2.11]

- **Statistiques des courses enrichies et onglets dédiés** : ouverture directe sur *Garanties* ou *Courses* dans la fenêtre *Stats*, avec moyenne mensuelle, panier moyen, plus gros ticket et détail des dépenses mois par mois et par magasin.

## [2.10]

- **Suivi et rappel de sauvegarde intelligent** : pastille chiffrée sur les boutons *Sauvegarder* et *Vers le cloud* indiquant le nombre de tickets ajoutés, modifiés ou supprimés depuis le dernier export, avec la date affichée dans le pied de page et un bandeau de rappel doux après 5 modifications ou 30 jours sans sauvegarde.

## [2.9]

- **Nouvel espace « Courses » séparé** : bascule entre *Garanties* et *Courses* en haut de l'écran ; les tickets de supermarché sont isolés des appareils garantis, avec calcul automatique du budget courses par mois et nettoyage des tickets de plus de 3 mois.
- **Recadrage auto et Scanner N&B par défaut** : activés automatiquement sur tous les nouveaux tickets (garanties et courses) pour des scans nets et légers, avec possibilité de décocher à tout moment.
- **Interface épurée et transitions douces** : en-tête simplifié pour aller à l'essentiel, voyant de mise à jour plus visible et micro-animations fluides à l'ouverture des menus et fenêtres.

## [2.8]

- **Statistiques des achats** : bouton *Stats* dans l'en-tête pour afficher le nombre de tickets, le montant total suivi, la valeur encore sous garantie ainsi que la répartition par année et par magasin.

## [2.7]

- **Accès direct au Wiki et au code source** : ajout de liens vers la documentation d'auto-hébergement et le code source libre dans le mode d'emploi.

## [2.6]

- **Nouveau bouton « Vers le cloud »** : en complément du bouton *Sauvegarder* (téléchargement direct en `.json` sur l'appareil), ouverture du menu de partage pour déposer la sauvegarde où souhaité (Nextcloud, Drive, Proton...), avec restauration compatible `.json` et `.txt`.

## [2.4]

- **Rappels avant expiration de garantie** : bandeau d'alerte automatique dès qu'une garantie arrive à moins de 90 jours de l'échéance, et bouton *Rappel agenda* sur chaque fiche pour créer un événement calendrier 30 jours avant la fin (100 % local, sans serveur).

## [2.3]

- **Thèmes de couleurs personnalisables** : bouton *Thème* dans l'en-tête pour choisir la couleur principale parmi 8 teintes tout en conservant le mode clair ou sombre de l'appareil.

## [2.2]

- **Mise à jour automatique intelligente** : actualisation automatique du cache dès qu'une nouvelle version est publiée, avec bandeau non intrusif si une saisie est en cours.
- **Notes de version et feuille de route** : ajout des boutons *Nouveautés* et *À venir* pour suivre les évolutions de l'application.

## [2.1]

- **Scanner N&B, PDF et restauration sans doublons** : filtre noir et blanc contrasté, recadrage manuel, factures PDF, zoom plein écran et fusion intelligente JSON.
