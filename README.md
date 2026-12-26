# 🧾 GardeTicket

Application web (PWA) pour garder ses garanties, ses tickets de courses et ses pleins carburant.
Tout est stocké **uniquement dans le navigateur du téléphone** : aucune donnée n'est envoyée à un serveur.

> 📚 **Documentation complète :**
> - 🇫🇷 **Français :** [wiki.blablalinux.be/fr/gardeticket](https://wiki.blablalinux.be/fr/gardeticket)
> - 🇬🇧 **English :** [wiki.blablalinux.be/en/gardeticket](https://wiki.blablalinux.be/en/gardeticket)

- 🗂️ Trois espaces séparés : **🛡️ Garanties** (appareils et factures garantis classables par catégorie avec filtres combinés), **🛒 Courses** (tickets de supermarché avec budget mensuel et nettoyage +3 mois) et **⛽ Carburant** (pleins avec type de carburant, litres/kWh, prix unitaire à 3 décimales, compteur km, calcul automatique à la pompe, consommation L/100 km, budget mensuel et nettoyage +3 mois)
- 🔍 **Lecture automatique (OCR)** : bouton *Lire (OCR)* sur les photos de tickets pour préremplir localement la date, le total, le magasin et la ville déjà connus (et les infos carburant) via Tesseract.js chargé à la demande
- 📑 **Tickets multi-pages** : jusqu'à 6 photos ou factures PDF par achat (recadrage et rotation par page, navigation plein écran et partage groupé)
- 📷 Photo du ticket (recadrage automatique et filtre scanner N&B activés par défaut) ou facture PDF
- 📄 **Export PDF récapitulatif SAV** (`📄 Dossier PDF`) : génération 100 % locale d'un dossier A4 aux couleurs du thème avec les infos de garantie, le numéro de série et tous les justificatifs
- 🔔 Alerte avant expiration de la garantie et rappel agenda (`.ics`)
- 💼 **Tickets professionnels** : case à cocher dédiée (garanties, courses et carburant), badge *Pro*, filtre dynamique *Tous / Perso / Pro*, sous-total pro dans les stats et colonne *Pro* dans l'export CSV
- 📊 Statistiques des achats détaillées (onglets dédiés Garanties / Courses / Carburant : montant total, valeur sous garantie, moyenne mensuelle, panier moyen, plus gros ticket, répartition par année, catégorie et magasin/station) et **export CSV**
- ☰ En-tête compact sur mobile (*Stats* + *Menu* regroupant l'aide, les thèmes, les nouveautés et la feuille de route)
- 💾 Suivi intelligent des sauvegardes (compteur de modifications et rappel doux), export local (`.json`), envoi vers le cloud (`.txt`) et restauration sans doublons
- 🎨 8 thèmes de couleurs, mode clair/sombre automatique et favicon SVG plein cadre
- 📴 Fonctionne hors connexion (service worker)

Application statique : HTML, CSS et JavaScript, sans dépendance ni build.

<p align="center">
  <img src="docs/apercu-01.jpg" alt="Espace Garanties GardeTicket" height="460">&nbsp;&nbsp;
  <img src="docs/apercu-08.jpg" alt="Statistiques des courses GardeTicket" height="460">&nbsp;&nbsp;
  <img src="docs/apercu-06.jpg" alt="Formulaire Carburant GardeTicket" height="460">
</p>

<details>
<summary>Voir plus d'aperçus (Stats garanties, Menu et Catégories)</summary>

<p align="center">
  <img src="docs/apercu-07.jpg" alt="Statistiques des garanties GardeTicket" height="300">&nbsp;&nbsp;
  <img src="docs/apercu-09.jpg" alt="Menu principal GardeTicket" height="300">&nbsp;&nbsp;
  <img src="docs/apercu-10.png" alt="Filtre par catégories GardeTicket" height="300">
</p>

</details>

## Structure du dépôt

```text
app/                fichiers publiés (index.html, aide.html, app.js, theme-init.js, style.css, sw.js, manifest.json, favicon.svg, icônes)
deploy/             install.sh, gabarits nginx (proxied / standalone / docker), config NPM, page 403 « mobile uniquement »
Dockerfile          image Docker basée sur nginx:alpine
docker-compose.yml  déploiement prêt à l'emploi via ghcr.io
```

## Trois façons de l'héberger

### 1. Avec Docker / Docker Compose (recommandé pour auto-hébergeurs)

L'image multi-architecture (`linux/amd64` et `linux/arm64`) est publiée automatiquement sur GitHub Container Registry (`ghcr.io/anyblabla/gardeticket:latest`) et sur mon Gitea (`gitea.blablalinux.be/blablalinux/gardeticket:latest`).

```bash
mkdir -p gardeticket && cd gardeticket
cat << 'YAML' > docker-compose.yml
services:
  gardeticket:
    image: ghcr.io/anyblabla/gardeticket:latest
    container_name: gardeticket
    restart: unless-stopped
    ports:
      - "8080:80"
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- [http://127.0.0.1/](http://127.0.0.1/) > /dev/null || exit 1"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 10s
YAML
docker compose up -d
```

#### 🏷️ Tags Docker disponibles

- `:latest` — Dernière version stable recommandée (branche `main`).
- `:2.20` (ou `:v2.20`) — Version précise, idéale pour figer son installation et éviter les mises à jour automatiques.
- `:dev` — Version de développement (branche `dev`). Elle contient les nouveautés en cours de test et peut être instable : à réserver aux tests, pas à un usage quotidien.

Pour tester la branche `dev` dans ton `docker-compose.yml`, remplace simplement `:latest` par `:dev` (en gardant le mapping `"8080:80"`).

> ℹ️ Même hébergée via Docker, l'application reste **100 % côté client** : aucun volume n'est nécessaire (en monter un bloquerait d'ailleurs les mises à jour automatiques de l'image), les tickets restent stockés dans le navigateur de chaque téléphone. Place le conteneur derrière un reverse proxy en **HTTPS** (voir les réglages NPM ci-dessous) pour activer la PWA et l'appareil photo.

<details>
<summary>Personnaliser les fichiers de l'application avec Docker (avancé)</summary>

Si tu souhaites modifier toi-même le code HTML/CSS/JS tout en utilisant Docker, extrais d'abord le dossier web du conteneur avant de le monter en volume (les mises à jour automatiques de l'interface ne s'appliqueront alors plus) :

```bash
docker cp gardeticket:/var/www/gardeticket ./www
```

Ajoute ensuite le volume dans `docker-compose.yml` et redémarre le conteneur :

```yaml
    volumes:
      - ./www:/var/www/gardeticket:ro
```

</details>

### 2. Derrière un reverse proxy (Nginx Proxy Manager) — script Debian

Depuis GitHub :

```bash
sudo apt-get install -y git
git clone [https://github.com/anyblabla/gardeticket.git](https://github.com/anyblabla/gardeticket.git)
cd gardeticket
sudo bash deploy/install.sh
```

Ou depuis le miroir Gitea :

```bash
sudo apt-get install -y git
git clone [https://gitea.blablalinux.be/blablalinux/gardeticket.git](https://gitea.blablalinux.be/blablalinux/gardeticket.git)
cd gardeticket
sudo bash deploy/install.sh
```

Le serveur sert l'appli en HTTP sur le port 80 avec un vhost minimal. Dans NPM :

- **Détails** : `http`, IP du serveur, port `80` (ou `8080` avec Docker) ;
- **SSL** : certificat, Forcer SSL, HTTP/2, HSTS ;
- **Configuration Nginx personnalisée** : colle le contenu de [`deploy/npm-advanced-config.conf`](deploy/npm-advanced-config.conf)
  (en-têtes de sécurité, CSP, blocage des ordinateurs de bureau). Copie aussi la page [`deploy/403_gardeticket/index.html`](deploy/403_gardeticket/index.html) dans le dossier `data/403_gardeticket/` de NPM (visible dans le conteneur sous `/data/403_gardeticket/`) : c'est ce que verront les visiteurs sur ordinateur.
- **Emplacements personnalisés** : ajoute `/sw.js` (vers `http://<IP_SERVEUR>:80`) avec `Cache-Control "no-cache, no-store, must-revalidate"` et `X-Content-Type-Options "nosniff"` pour éviter qu'un vieux service worker reste en cache.

### 3. Serveur autonome avec HTTPS (Let's Encrypt)

```bash
sudo bash deploy/install.sh --standalone --domain tickets.exemple.be --email toi@exemple.be
```

Le vhost nginx porte alors lui-même les en-têtes de sécurité, la CSP et le blocage des ordinateurs.

### Ce que fait le script `deploy/install.sh`

1. installe `nginx` (et `certbot` si `--email`) ;
2. copie `app/` dans `/var/www/gardeticket` (propriétaire `root`, dossiers `755`, fichiers `644`) ;
3. crée et active le vhost `/etc/nginx/sites-available/gardeticket.conf` ;
4. teste la configuration, recharge nginx et vérifie que le site répond.

Il est relançable : un vhost existant n'est pas écrasé (sauf `--force-nginx`). L'ancien contenu du site est conservé dans `/var/backups/gardeticket/previous`, et un ancien vhost nommé `gardeticket` (sans `.conf`) y est mis de côté.

### Options du script

| Option | Effet |
| --- | --- |
| `--domain NOM` | nom de domaine du vhost (défaut : site par défaut) |
| `--standalone` | vhost autonome (en-têtes, CSP, blocage bureau) |
| `--email ADRESSE` | HTTPS Let's Encrypt (implique `--standalone`, nécessite `--domain`) |
| `--web-root CHEMIN` | dossier de publication (défaut `/var/www/gardeticket`) |
| `--allow-desktop` | avec `--standalone` : n'interdit pas les ordinateurs |
| `--update` | redéploie seulement les fichiers, sans toucher à nginx |
| `--force-nginx` | régénère le vhost même s'il existe déjà |
| `--uninstall` | supprime le site (nginx reste installé) |

## Mise à jour

**Avec Docker Compose :**

```bash
docker compose pull && docker compose up -d
```

*(Compatible également avec Watchtower pour les mises à jour automatiques.)*

**Avec le script d'installation :**

```bash
cd gardeticket
git pull
sudo bash deploy/install.sh --update
```

> ⚠️ Le service worker met les fichiers en cache hors ligne. À chaque modification des fichiers de `app/`,
> incrémente `CACHE_NAME` dans `app/sw.js` (ex. `gardeticket-v47`), sinon les téléphones garderont l'ancienne version.

## Points importants

- **HTTPS obligatoire** : sans lui, le service worker et l'installation en application ne fonctionnent pas.
- **Publier à la racine d'un domaine ou sous-domaine** : `manifest.json` et `sw.js` utilisent des chemins absolus (`/`, `/icon-192.png`…).
- **CSP adaptée pour l'OCR** : pas de JavaScript inline dans les pages (`theme-init.js`, aucun `onclick="…"`), mais le chargement à la demande de Tesseract.js nécessite `'wasm-unsafe-eval'`, `blob:`, `https://cdn.jsdelivr.net` (`script-src`, `worker-src`, `connect-src`) et `https://tessdata.projectnaptha.com` (`connect-src`).
- **Mobile uniquement** : détection par User-Agent, donc contournable ; l'exception `Uptime-Kuma` laisse passer la supervision.
- Le vhost envoie `Cache-Control: no-cache` pour que les mises à jour soient bien récupérées.

## Licence

Logiciel libre sous licence [GNU AGPL v3](https://www.gnu.org/licenses/agpl-3.0.html) — voir le fichier [`LICENSE`](LICENSE).
Tu peux l'utiliser, l'étudier, le modifier et le partager ; si tu publies une version modifiée (y compris en l'hébergeant comme service), son code source doit rester disponible sous la même licence.

---

> **Auteur** : ce guide est proposé par **Amaury aka BlablaLinux**. Retrouvez tous mes services sur [blablalinux.be/mes-services-publics/](https://blablalinux.be/mes-services-publics/).
