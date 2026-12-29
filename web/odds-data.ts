/** Bundled population and workforce estimates for the "Your Odds" view, in millions. */
export const WORLD_ADULTS_M = 5700; // fallback until /api/reference has data

// adults per country, millions; fallbacks for countries the weekly
// World Bank refresh cannot cover (e.g. Taiwan, Guernsey) or before it runs
export const COUNTRY_ADULTS_M: Record<string, number> = {
  "Afghanistan": 21, "Albania": 2.2, "Algeria": 30, "Argentina": 33, "Armenia": 2.2,
  "Australia": 20.5, "Austria": 7.5, "Barbados": 0.22, "Belgium": 9.2, "Belize": 0.26,
  "Brazil": 160, "Bulgaria": 5.5, "Canada": 32, "Chile": 15, "China": 1130,
  "Colombia": 39, "Croatia": 3.3, "Cyprus": 0.95, "Czech Republic": 8.6, "Denmark": 4.7,
  "Egypt": 68, "Estonia": 1.06, "Eswatini (Swaziland)": 0.7, "Finland": 4.5, "France": 52,
  "Georgia": 3, "Germany": 69, "Greece": 8.7, "Guernsey": 0.05, "Hong Kong": 6.4,
  "Hungary": 7.9, "Iceland": 0.29, "India": 1000, "Indonesia": 200, "Ireland": 3.9,
  "Israel": 6.7, "Italy": 50, "Japan": 105, "Kazakhstan": 13, "Lebanon": 4,
  "Liechtenstein": 0.031, "Lithuania": 2.3, "Luxembourg": 0.52, "Malaysia": 24, "Mexico": 92, "Monaco": 0.032,
  "Morocco": 27, "Nepal": 20, "Netherlands": 14.3, "New Zealand": 4, "Nigeria": 110,
  "Norway": 4.4, "Oman": 3.6, "Pakistan": 140, "Peru": 24, "Philippines": 75,
  "Poland": 31, "Portugal": 8.7, "Qatar": 2.6, "Romania": 15.5, "Russia": 115,
  "Saudi Arabia": 26, "Singapore": 4.9, "Slovakia": 4.4, "South Africa": 42,
  "South Korea": 44, "Spain": 39, "St. Kitts and Nevis": 0.04, "Sweden": 8.4,
  "Switzerland": 7.3, "Taiwan": 20, "Tanzania": 32, "Thailand": 57, "Turkey": 63,
  "Ukraine": 30, "United Arab Emirates": 8.5, "United Kingdom": 54, "United States": 262,
  "Uruguay": 2.7, "Venezuela": 21, "Vietnam": 74, "Zimbabwe": 8.5,
};

// global workforce per Forbes industry, millions, rough estimates
export const INDUSTRY_WORKERS_M: Record<string, number | null> = {
  "Technology": 70, "Finance & Investments": 65, "Fashion & Retail": 420,
  "Manufacturing": 430, "Food & Beverage": 220, "Healthcare": 220,
  "Real Estate": 55, "Energy": 55, "Media & Entertainment": 45,
  "Metals & Mining": 35, "Automotive": 60, "Logistics": 140, "Telecom": 25,
  "Service": 500, "Construction & Engineering": 280, "Sports": 15,
  "Gambling & Casinos": 12, "Diversified": null, // no meaningful workforce
};
