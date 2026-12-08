# Chrono

Chrono suit tes **animés**, **séries** et **films** :

- la date et l'heure du prochain épisode dans **ton fuseau horaire**, avec un compte à rebours ;
- un calendrier des sorties sur 7 jours ;
- les **nouvelles saisons annoncées** ;
- **où regarder** chaque titre ;
- **les plus vus de la semaine** (Top 10 officiel Netflix et tendances AniList), avec un résumé en français.

Aucun compte, aucune clé d'API, aucune configuration. Ta liste et tes réglages restent dans ton navigateur (`localStorage`).

## Installation en une commande

Sur une machine Debian ou Ubuntu :

```bash
curl -fsSL https://raw.githubusercontent.com/__OWNER__/chrono/main/install.sh | bash
```

Le script :
1. installe `git`, `curl` et Docker (avec le plugin compose) s'ils manquent ;
2. clone le dépôt dans `/opt/chrono` ;
3. crée `.env` à partir de `.env.example` ;
4. lance le conteneur et attend qu'il réponde ;
5. ouvre le port dans `ufw` si `ufw` est actif ;
6. affiche l'adresse du site.

Il utilise `sudo` si tu n'es pas root.

### Mettre à jour

Relance la même commande. Le script fait un `git pull` puis reconstruit le conteneur. Ton fichier `.env` et le cache sont conservés.

### Changer de port

Au premier lancement ou plus tard :

```bash
curl -fsSL https://raw.githubusercontent.com/__OWNER__/chrono/main/install.sh | CHRONO_PORT=9000 bash
```

Tu peux aussi modifier `CHRONO_PORT` dans `/opt/chrono/.env`, puis lancer `cd /opt/chrono && sudo docker compose up -d`.

### Désinstaller

```bash
bash /opt/chrono/uninstall.sh
```

Le script arrête le conteneur, supprime l'image et le dossier `/opt/chrono`, et referme le port dans `ufw`. Docker reste installé.

## Réglages (`.env`)

| Variable | Défaut | Rôle |
|---|---|---|
| `CHRONO_PORT` | `8080` | Port public |
| `TZ` | `Europe/Paris` | Fuseau par défaut si le navigateur ne le donne pas |
| `CHRONO_COUNTRY` | `FR` | Pays du Top 10 Netflix par défaut : `FR`, `BE`, `CH` ou `CA` |

## Sources de données (gratuites, sans clé)

| Source | Utilisation |
|---|---|
| [AniList](https://anilist.co) (GraphQL) | Animés, films d'animation, planning de diffusion, tendances, suites annoncées, liens de streaming |
| [TVmaze](https://www.tvmaze.com) (CC BY-SA) | Séries, prochain épisode, saisons, planning France, États-Unis et plateformes web |
| [Top 10 Netflix](https://www.netflix.com/tudum/top10) | Fichier TSV public, téléchargé au plus une fois par jour |
| [Wikipédia FR](https://fr.wikipedia.org) (CC BY-SA) | Résumés en français, fiches de films |
| [Wikidata](https://www.wikidata.org) | Date de sortie des films |

Le serveur sert de proxy et de cache : le navigateur n'appelle jamais ces services directement, y compris pour les images.

Durées de cache :
- recherche : 1 h ;
- fiche : 6 h ;
- planning : 30 min ;
- top : 24 h ;
- résumé Wikipédia : 7 jours.

Le cache est enregistré dans `data/`. Si une source tombe, Chrono sert la dernière donnée connue, et le reste du site continue de marcher.

## Limites connues

- **Pas de top Prime Video, Disney+, Crunchyroll ou Apple TV+** : ces plateformes ne publient pas de classement gratuit.
- **Plateforme des films** : aucune source sans clé ne la donne de façon fiable. Les films du Top 10 Netflix sont indiqués sur Netflix. Pour les autres, Chrono affiche « Plateforme inconnue » et un lien de recherche JustWatch.
- **Calendrier des films** : seuls les films d'animation (AniList) y ont une date au jour près.
- **Plateformes des séries** : c'est la chaîne ou la plateforme d'origine (TVmaze), pas forcément le diffuseur français.
- **Résumés en anglais** : si aucun article Wikipédia FR ne correspond, le résumé AniList ou TVmaze s'affiche en anglais, avec la mention « Résumé en anglais ».
- **Rappels** : ils passent par l'API Notification du navigateur et ne marchent que tant que l'onglet Chrono est ouvert.
- **Premier démarrage** : il faut environ une minute pour remplir le cache, à cause des limites de débit d'AniList (30 requêtes par minute). Le site reste utilisable pendant ce temps.

## Développement

Il faut Node.js 22.

```bash
npm install
npm start          # http://localhost:8080
npm test           # node --test
```

Structure :

```
server/        Express : routes /api/*, clients AniList, TVmaze, Netflix, Wikipédia, cache
public/        index.html, css/, js/ (modules ES, sans étape de build), icônes SVG
data/          cache sur disque (volume Docker, ignoré par git)
test/          tests node --test
```

API (JSON normalisé, même forme pour un animé, une série ou un film) :
- `GET /api/health`
- `GET /api/search?q=&kind=all|anime|series|film`
- `GET /api/title/:source/:id` (source : `anilist`, `tvmaze` ou `wiki`)
- `GET /api/schedule?from=&to=` (horodatages en ms, 8 jours au plus)
- `GET /api/schedule/mine?ids=anilist:1,tvmaze:2`
- `GET /api/seasons?ids=&country=`
- `GET /api/top?country=FR&tab=netflix-series|netflix-films|anime`

## Licence

Code sous licence MIT. Les données restent sous la licence de leurs sources : CC BY-SA pour TVmaze et Wikipédia.
