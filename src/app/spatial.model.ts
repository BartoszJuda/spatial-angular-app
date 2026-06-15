export type Category = 'inwestycja' | 'konkurencja' | 'ryzyko' | 'transport' | 'usluga';

export interface SpatialFeature {
  id: number;
  name: string;
  category: Category;
  city: string;
  address: string;
  description: string;
  geometryType: 'Point';
  coordinates: [number, number]; // [lat, lng]
  score: number;
  monthlyTraffic: number;
  rentIndex: number;
  updatedAt: string;
}

export interface RouteAnalysis {
  id: number;
  name: string;
  points: Array<[number, number]>;
  distanceKm: number;
  nearbyCount: number;
  competitorCount: number;
  riskCount: number;
  recommendation: 'atrakcyjna' | 'neutralna' | 'ryzykowna';
  createdAt: string;
}
