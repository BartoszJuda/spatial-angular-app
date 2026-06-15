# GeoInsight Training App — Angular 19 mock

Szkoleniowa aplikacja Angular działająca w całości na mockach. Pokazuje typowy frontend dla systemu geoprzestrzennego, który później można podpiąć pod backend Python/PostGIS.

## Funkcje

- Dashboard z KPI i rankingiem lokalizacji
- Lista lokalizacji z filtrowaniem i tabelą
- Mapa Leaflet z markerami kategorii
- Panel szczegółów obiektu
- Mock logowania / guard po stronie klienta
- Formularz dodawania lokalizacji do mocków w pamięci
- Mock geokodowania dla kilku miast
- Eksport danych do GeoJSON
- Rysowanie polyline na mapie
- Analiza trasy: długość, obiekty w korytarzu, konkurencja, ryzyka i rekomendacja
- Zapisywanie i ponowne wczytywanie analiz tras

## Wersje szkoleniowe

Rekomendowane środowisko:

```bash
node -v # 22.x LTS
npm -v  # 10.x
```

Projekt jest przygotowany na Angular 19.

## Uruchomienie

```bash
npm ci
npm start
```

Jeśli nie masz `package-lock.json` albo chcesz przebudować zależności:

```bash
npm install
npm start
```

## Rysowanie trasy

Wejdź w zakładkę **Mapa i trasy**, kliknij **Rysuj polyline**, a następnie klikaj na mapie, aby dodawać kolejne punkty trasy. Aplikacja policzy długość trasy i znajdzie mockowane obiekty położone w korytarzu analizy.
