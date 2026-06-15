import { AfterViewInit, Component, computed, signal, ViewEncapsulation } from '@angular/core';
import { FormsModule } from '@angular/forms';
import * as L from 'leaflet';
import { MOCK_FEATURES, MOCK_ROUTES } from './mock-spatial-data';
import { Category, RouteAnalysis, SpatialFeature } from './spatial.model';

type View = 'dashboard' | 'locations' | 'map' | 'analysis' | 'new';

type LocationForm = {
  name: string;
  category: Category;
  city: string;
  address: string;
  lat: number;
  lng: number;
  description: string;
};

@Component({
  selector: 'app-root',
  imports: [FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  encapsulation: ViewEncapsulation.None,
})
export class App implements AfterViewInit {
  protected readonly title = 'GeoInsight Training App';

  protected readonly categories: Array<Category | 'wszystkie'> = [
    'wszystkie',
    'inwestycja',
    'konkurencja',
    'ryzyko',
    'transport',
    'usluga',
  ];

  protected readonly views: Array<{ id: View; label: string }> = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'locations', label: 'Lokalizacje' },
    { id: 'map', label: 'Mapa i trasy' },
    { id: 'analysis', label: 'Analiza' },
    { id: 'new', label: 'Dodaj lokalizację' },
  ];

  protected readonly activeView = signal<View>('dashboard');
  protected readonly query = signal('');
  protected readonly category = signal<Category | 'wszystkie'>('wszystkie');
  protected readonly selected = signal<SpatialFeature | null>(MOCK_FEATURES[0]);
  protected readonly features = signal<SpatialFeature[]>([...MOCK_FEATURES]);
  protected readonly routes = signal<RouteAnalysis[]>([...MOCK_ROUTES]);
  protected readonly isLoggedIn = signal(true);
  protected readonly drawingMode = signal(false);
  protected readonly routePoints = signal<Array<[number, number]>>([]);
  protected readonly corridorMeters = signal(600);
  protected readonly geoQuery = signal('');
  protected readonly geoResult = signal('');

  protected form: LocationForm = {
    name: '',
    category: 'inwestycja',
    city: 'Warszawa',
    address: '',
    lat: 52.2297,
    lng: 21.0122,
    description: '',
  };

  protected readonly filteredFeatures = computed(() => {
    const q = this.query().trim().toLowerCase();
    const category = this.category();

    return this.features().filter((feature) => {
      const matchesCategory = category === 'wszystkie' || feature.category === category;
      const matchesQuery =
        !q ||
        [feature.name, feature.city, feature.address, feature.description].some((value) =>
          value.toLowerCase().includes(q),
        );

      return matchesCategory && matchesQuery;
    });
  });

  protected readonly averageScore = computed(() =>
    Math.round(this.features().reduce((sum, f) => sum + f.score, 0) / this.features().length),
  );

  protected readonly competitorCount = computed(
    () => this.features().filter((f) => f.category === 'konkurencja').length,
  );

  protected readonly investmentCount = computed(
    () => this.features().filter((f) => f.category === 'inwestycja').length,
  );

  protected readonly riskCount = computed(
    () => this.features().filter((f) => f.category === 'ryzyko').length,
  );

  protected readonly bestLocations = computed(() =>
    [...this.features()].sort((a, b) => b.score - a.score).slice(0, 5),
  );

  protected readonly categorySummary = computed(() =>
    this.categories
      .filter((c) => c !== 'wszystkie')
      .map((category) => ({
        category,
        count: this.features().filter((feature) => feature.category === category).length,
      })),
  );

  protected readonly currentRouteDistance = computed(() =>
    this.calculateRouteDistance(this.routePoints()),
  );

  protected readonly nearbyRouteFeatures = computed(() =>
    this.findNearbyRouteFeatures(this.routePoints(), this.corridorMeters()),
  );

  protected readonly nearbyCompetitorsCount = computed(
    () => this.nearbyRouteFeatures().filter((f) => f.category === 'konkurencja').length,
  );

  protected readonly nearbyRisksCount = computed(
    () => this.nearbyRouteFeatures().filter((f) => f.category === 'ryzyko').length,
  );

  protected readonly nearbyTransportCount = computed(
    () => this.nearbyRouteFeatures().filter((f) => f.category === 'transport').length,
  );

  protected readonly nearbyInvestmentsCount = computed(
    () => this.nearbyRouteFeatures().filter((f) => f.category === 'inwestycja').length,
  );

  protected readonly routePotentialScore = computed(() => {
    const nearby = this.nearbyRouteFeatures();

    if (this.routePoints().length < 2 || nearby.length === 0) {
      return 0;
    }

    const avgScore = nearby.reduce((sum, f) => sum + f.score, 0) / nearby.length;
    const transportBonus = this.nearbyTransportCount() * 4;
    const investmentBonus = this.nearbyInvestmentsCount() * 5;
    const competitorPenalty = this.nearbyCompetitorsCount() * 6;
    const riskPenalty = this.nearbyRisksCount() * 14;

    const score = avgScore + transportBonus + investmentBonus - competitorPenalty - riskPenalty;

    return Math.max(0, Math.min(100, Math.round(score)));
  });

  protected readonly bestRouteLocation = computed(() => {
    const nearby = this.nearbyRouteFeatures();

    if (!nearby.length) {
      return null;
    }

    return [...nearby].sort((a, b) => {
      const scoreA = this.calculateLocationPotential(a);
      const scoreB = this.calculateLocationPotential(b);
      return scoreB - scoreA;
    })[0];
  });

  protected readonly currentRecommendation = computed((): RouteAnalysis['recommendation'] => {
    const score = this.routePotentialScore();

    if (score >= 70) {
      return 'atrakcyjna';
    }

    if (score < 40 || this.nearbyRisksCount() > 0 || this.nearbyCompetitorsCount() >= 3) {
      return 'ryzykowna';
    }

    return 'neutralna';
  });

  private map?: L.Map;
  private markers: L.LayerGroup = L.layerGroup();
  private routeLayer: L.LayerGroup = L.layerGroup();
  private corridorLayer: L.LayerGroup = L.layerGroup();
  private routeLine?: L.Polyline;

  ngAfterViewInit(): void {
    // Mapa jest inicjalizowana dopiero po wejściu w widok "Mapa i trasy".
  }

  protected setView(view: View): void {
    const previousView = this.activeView();

    if (previousView === 'map' && view !== 'map') {
      this.destroyMap();
    }

    this.activeView.set(view);

    if (view === 'map') {
      setTimeout(() => {
        this.initMapIfNeeded();
        this.renderMarkers();
        this.renderRoute();

        setTimeout(() => {
          this.map?.invalidateSize();
        }, 100);
      }, 150);
    }
  }

  protected setQuery(value: string): void {
    this.query.set(value);
    this.renderMarkers();
  }

  protected setCategory(value: Category | 'wszystkie'): void {
    this.category.set(value);
    this.renderMarkers();
  }

  protected setCorridorMeters(value: number | string): void {
    this.corridorMeters.set(Number(value));
    this.renderMarkers();
    this.renderRoute();
  }

  protected toggleLogin(): void {
    this.isLoggedIn.update((value) => !value);
  }

  protected resetFilters(): void {
    this.query.set('');
    this.category.set('wszystkie');
    this.renderMarkers();
  }

  protected selectFeature(feature: SpatialFeature): void {
    this.selected.set(feature);
    this.setView('map');

    setTimeout(() => {
      this.initMapIfNeeded();
      this.map?.setView(feature.coordinates, 13, { animate: true });
      this.map?.invalidateSize();
    }, 250);
  }

  protected showOnMap(feature: SpatialFeature): void {
    this.selected.set(feature);
    this.setView('map');

    setTimeout(() => {
      this.initMapIfNeeded();
      this.map?.setView(feature.coordinates, 14, { animate: true });
      this.map?.invalidateSize();
    }, 250);
  }

  protected startDrawing(): void {
    this.drawingMode.set(true);
    this.routePoints.set([]);
    this.setView('map');

    setTimeout(() => {
      this.initMapIfNeeded();
      this.renderRoute();
      this.map?.invalidateSize();
    }, 250);
  }

  protected stopDrawing(): void {
    this.drawingMode.set(false);
  }

  protected undoPoint(): void {
    this.routePoints.update((points) => points.slice(0, -1));
    this.renderMarkers();
    this.renderRoute();
  }

  protected clearRoute(): void {
    this.routePoints.set([]);
    this.drawingMode.set(false);
    this.renderMarkers();
    this.renderRoute();
  }

  protected saveRoute(): void {
    const points = this.routePoints();

    if (points.length < 2) {
      return;
    }

    const route: RouteAnalysis = {
      id: Date.now(),
      name: `Trasa szkoleniowa #${this.routes().length + 1}`,
      points: [...points],
      distanceKm: this.currentRouteDistance(),
      nearbyCount: this.nearbyRouteFeatures().length,
      competitorCount: this.nearbyCompetitorsCount(),
      riskCount: this.nearbyRisksCount(),
      recommendation: this.currentRecommendation(),
      createdAt: new Date().toISOString().slice(0, 10),
    };

    this.routes.update((routes) => [route, ...routes]);
    this.drawingMode.set(false);
  }

  protected loadRoute(route: RouteAnalysis): void {
    this.routePoints.set([...route.points]);
    this.setView('map');

    setTimeout(() => {
      this.initMapIfNeeded();
      this.renderMarkers();
      this.renderRoute();

      if (route.points.length) {
        this.map?.fitBounds(L.latLngBounds(route.points), { padding: [40, 40] });
      }

      this.map?.invalidateSize();
    }, 250);
  }

  protected addLocation(): void {
    if (!this.form.name.trim() || !this.form.address.trim()) {
      return;
    }

    const feature: SpatialFeature = {
      id: Date.now(),
      name: this.form.name,
      category: this.form.category,
      city: this.form.city,
      address: this.form.address,
      description:
        this.form.description || 'Lokalizacja dodana w mockowanej aplikacji szkoleniowej.',
      geometryType: 'Point',
      coordinates: [Number(this.form.lat), Number(this.form.lng)],
      score: Math.floor(45 + Math.random() * 50),
      monthlyTraffic: Math.floor(15000 + Math.random() * 120000),
      rentIndex: Math.floor(30 + Math.random() * 60),
      updatedAt: new Date().toISOString().slice(0, 10),
    };

    this.features.update((features) => [feature, ...features]);
    this.selected.set(feature);
    this.renderMarkers();
    this.showOnMap(feature);

    this.form = {
      name: '',
      category: 'inwestycja',
      city: 'Warszawa',
      address: '',
      lat: 52.2297,
      lng: 21.0122,
      description: '',
    };
  }

  protected mockGeocode(): void {
    const query = this.geoQuery().toLowerCase();

    const dictionary: Record<string, [number, number]> = {
      warszawa: [52.2297, 21.0122],
      kraków: [50.0647, 19.945],
      krakow: [50.0647, 19.945],
      wrocław: [51.1079, 17.0385],
      wroclaw: [51.1079, 17.0385],
      gdańsk: [54.352, 18.6466],
      gdansk: [54.352, 18.6466],
      poznań: [52.4064, 16.9252],
      poznan: [52.4064, 16.9252],
      łódź: [51.7592, 19.456],
      lodz: [51.7592, 19.456],
    };

    const match = Object.keys(dictionary).find((key) => query.includes(key));
    const coords: [number, number] = match ? dictionary[match] : [52.2297, 21.0122];

    this.form.lat = coords[0];
    this.form.lng = coords[1];
    this.geoResult.set(`Mock geocoder: ${coords[0].toFixed(4)}, ${coords[1].toFixed(4)}`);

    this.setView('map');

    setTimeout(() => {
      this.initMapIfNeeded();
      this.map?.setView(coords, 12);
      this.map?.invalidateSize();
    }, 250);
  }

  protected exportGeoJson(): string {
    return JSON.stringify(
      {
        type: 'FeatureCollection',
        features: this.filteredFeatures().map((feature) => ({
          type: 'Feature',
          properties: {
            id: feature.id,
            name: feature.name,
            category: feature.category,
            score: feature.score,
          },
          geometry: {
            type: 'Point',
            coordinates: [feature.coordinates[1], feature.coordinates[0]],
          },
        })),
      },
      null,
      2,
    );
  }

  protected exportRouteAnalysisGeoJson(): string {
    return JSON.stringify(
      {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {
              kind: 'route',
              distanceKm: this.currentRouteDistance(),
              corridorMeters: this.corridorMeters(),
              recommendation: this.currentRecommendation(),
              potentialScore: this.routePotentialScore(),
            },
            geometry: {
              type: 'LineString',
              coordinates: this.routePoints().map((point) => [point[1], point[0]]),
            },
          },
          ...this.nearbyRouteFeatures().map((feature) => ({
            type: 'Feature',
            properties: {
              kind: 'nearby-location',
              id: feature.id,
              name: feature.name,
              category: feature.category,
              score: feature.score,
            },
            geometry: {
              type: 'Point',
              coordinates: [feature.coordinates[1], feature.coordinates[0]],
            },
          })),
        ],
      },
      null,
      2,
    );
  }

  protected focusBestRouteLocation(): void {
    const best = this.bestRouteLocation();

    if (!best) {
      return;
    }

    this.showOnMap(best);
  }

  private initMapIfNeeded(): void {
    if (this.map) {
      return;
    }

    const mapElement = document.getElementById('map');

    if (!mapElement) {
      console.error('Map container #map not found');
      return;
    }

    this.map = L.map(mapElement, { zoomControl: true }).setView([52.1, 19.4], 6);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(this.map);

    this.corridorLayer.addTo(this.map);
    this.markers.addTo(this.map);
    this.routeLayer.addTo(this.map);

    this.map.on('click', (event: L.LeafletMouseEvent) => this.handleMapClick(event));

    this.renderMarkers();
    this.renderRoute();

    setTimeout(() => {
      this.map?.invalidateSize();
    }, 100);
  }

  private destroyMap(): void {
    if (!this.map) {
      return;
    }

    this.map.off();
    this.map.remove();
    this.map = undefined;

    this.markers = L.layerGroup();
    this.routeLayer = L.layerGroup();
    this.corridorLayer = L.layerGroup();
    this.routeLine = undefined;
  }

  private handleMapClick(event: L.LeafletMouseEvent): void {
    if (!this.drawingMode()) {
      return;
    }

    this.routePoints.update((points) => [...points, [event.latlng.lat, event.latlng.lng]]);
    this.renderMarkers();
    this.renderRoute();
  }

  private renderMarkers(): void {
    if (!this.map) {
      return;
    }

    this.markers.clearLayers();

    const nearbyIds = new Set(this.nearbyRouteFeatures().map((f) => f.id));

    for (const feature of this.filteredFeatures()) {
      const isNearby = nearbyIds.has(feature.id);

      const marker = L.marker(feature.coordinates, {
        icon: this.createIcon(feature.category, isNearby),
      })
        .bindPopup(
          `
          <strong>${feature.name}</strong><br>
          ${feature.city}<br>
          Kategoria: ${feature.category}<br>
          Score: ${feature.score}<br>
          ${isNearby ? '<strong>W korytarzu analizy</strong>' : ''}
        `,
        )
        .on('click', () => this.selected.set(feature));

      this.markers.addLayer(marker);
    }
  }

  private renderRoute(): void {
    if (!this.map) {
      return;
    }

    this.routeLayer.clearLayers();
    this.corridorLayer.clearLayers();
    this.routeLine = undefined;

    const points = this.routePoints();
    const corridor = this.corridorMeters();

    if (points.length > 0) {
      for (const point of points) {
        L.circle(point, {
          radius: corridor,
          interactive: false,
          opacity: 0.15,
          fillOpacity: 0.08,
        }).addTo(this.corridorLayer);
      }
    }

    if (points.length >= 2) {
      L.polyline(points, {
        weight: Math.max(12, Math.min(60, corridor / 25)),
        opacity: 0.16,
        interactive: false,
      }).addTo(this.corridorLayer);

      this.routeLine = L.polyline(points, {
        weight: 5,
      }).addTo(this.routeLayer);
    }

    points.forEach((point, index) => {
      L.circleMarker(point, {
        radius: 7,
      })
        .bindTooltip(`${index + 1}`)
        .addTo(this.routeLayer);
    });
  }

  private createIcon(category: Category, isNearby = false): L.DivIcon {
    const size = isNearby ? 42 : 34;
    const anchor = size / 2;

    return L.divIcon({
      className: 'geo-div-icon',
      html: `
      <div class="geo-marker geo-marker--${category} ${isNearby ? 'geo-marker--nearby' : ''}">
        <span>${this.getCategoryLabel(category)}</span>
      </div>
    `,
      iconSize: [size, size],
      iconAnchor: [anchor, anchor],
      popupAnchor: [0, -anchor],
    });
  }

  private calculateLocationPotential(feature: SpatialFeature): number {
    const categoryBonus: Record<Category, number> = {
      inwestycja: 18,
      transport: 14,
      usluga: 8,
      konkurencja: -18,
      ryzyko: -35,
    };

    const trafficBonus = Math.min(20, Math.round(feature.monthlyTraffic / 8000));
    const rentPenalty = Math.round(feature.rentIndex / 5);

    return Math.max(
      0,
      Math.min(100, feature.score + categoryBonus[feature.category] + trafficBonus - rentPenalty),
    );
  }

  private calculateRouteDistance(points: Array<[number, number]>): number {
    let distance = 0;

    for (let i = 1; i < points.length; i++) {
      distance += this.haversine(points[i - 1], points[i]);
    }

    return Math.round(distance * 100) / 100;
  }

  private findNearbyRouteFeatures(
    points: Array<[number, number]>,
    corridorMeters: number,
  ): SpatialFeature[] {
    if (points.length < 2) {
      return [];
    }

    return this.features().filter((feature) => {
      for (let i = 1; i < points.length; i++) {
        const distance = this.distancePointToSegmentMeters(
          feature.coordinates,
          points[i - 1],
          points[i],
        );

        if (distance <= corridorMeters) {
          return true;
        }
      }

      return false;
    });
  }

  private haversine(a: [number, number], b: [number, number]): number {
    const r = 6371;
    const dLat = this.toRad(b[0] - a[0]);
    const dLng = this.toRad(b[1] - a[1]);
    const lat1 = this.toRad(a[0]);
    const lat2 = this.toRad(b[0]);

    const value =
      Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

    return 2 * r * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
  }

  private distancePointToSegmentMeters(
    p: [number, number],
    a: [number, number],
    b: [number, number],
  ): number {
    const metersPerDegLat = 111_320;
    const metersPerDegLng = 111_320 * Math.cos(this.toRad((a[0] + b[0]) / 2));

    const px = p[1] * metersPerDegLng;
    const py = p[0] * metersPerDegLat;

    const ax = a[1] * metersPerDegLng;
    const ay = a[0] * metersPerDegLat;

    const bx = b[1] * metersPerDegLng;
    const by = b[0] * metersPerDegLat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    if (lenSq === 0) {
      return Math.hypot(px - ax, py - ay);
    }

    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));

    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  private toRad(value: number): number {
    return (value * Math.PI) / 180;
  }

  private getCategoryLabel(category: Category): string {
    const labels: Record<Category, string> = {
      inwestycja: 'I',
      konkurencja: 'K',
      ryzyko: 'R',
      transport: 'T',
      usluga: 'U',
    };

    return labels[category];
  }
}
