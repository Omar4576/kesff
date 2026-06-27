const express = require('express');
const { PLACES_DATA, CATEGORIES, CITIES, WEEK_DAYS, SEED_REVIEWS } = require('../../js/data');
const db = require('../data/db');

const router = express.Router();

// Converts a DB business row into a place-compatible object the frontend understands
function businessToPlace(b) {
  const ICONS = {
    restaurant: '🍽️', teahouse: '☕', hotel: '🏨', nightlife: '🎉',
    sports: '⚽', kids: '🎢', cinema: '🎬', carwash: '🚗', activities: '🎯',
  };
  let photos = [];
  try { photos = JSON.parse(b.photos || '[]'); } catch (e) {}

  return {
    id: b.id,
    name: b.name,
    category: b.category,
    subcategory: b.subcategory || '',
    city: b.city,
    address: b.address || '',
    phone: b.phone || '',
    website: b.website || '',
    description: b.description || '',
    rating: 0,
    reviews: 0,
    price: '$',
    tags: [],
    hours: {},
    amenities: [],
    image: ICONS[b.category] || '📍',
    lat: 0,
    lng: 0,
    verified: !!b.verified,
    popular: false,
    photos,
    _fromDb: true,
  };
}

function getMergedPlacesData() {
  // Start with a deep copy of static data
  const merged = {};
  Object.keys(PLACES_DATA).forEach(city => {
    merged[city] = [...PLACES_DATA[city]];
  });

  // Pull approved businesses from DB and inject into correct city bucket
  try {
    const businesses = db.prepare("SELECT * FROM businesses WHERE status = 'approved'").all();
    businesses.forEach(b => {
      const place = businessToPlace(b);
      if (!merged[b.city]) merged[b.city] = [];
      // Avoid duplicates if already present
      if (!merged[b.city].find(p => String(p.id) === String(b.id))) {
        merged[b.city].push(place);
      }
    });
  } catch (e) {
    console.error('catalog: could not load DB businesses:', e.message);
  }

  return merged;
}

function allPlaces(placesData) {
  return Object.values(placesData).flat();
}

function filterPlaces(query = {}, placesData) {
  let places = allPlaces(placesData);
  if (query.city) places = places.filter(p => p.city === query.city);
  if (query.category) places = places.filter(p => p.category === query.category);
  if (query.price) places = places.filter(p => p.price === query.price);
  if (query.verified === '1') places = places.filter(p => p.verified);
  if (query.tag) places = places.filter(p => Array.isArray(p.tags) && p.tags.includes(query.tag));
  if (query.q) {
    const q = String(query.q).toLowerCase();
    places = places.filter(p =>
      p.name.toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q) ||
      (p.subcategory || '').toLowerCase().includes(q) ||
      (Array.isArray(p.tags) ? p.tags.some(t => t.toLowerCase().includes(q)) : false)
    );
  }
  if (query.sort === 'rating') places = [...places].sort((a, b) => b.rating - a.rating);
  else if (query.sort === 'reviews') places = [...places].sort((a, b) => b.reviews - a.reviews);
  else if (query.sort === 'name') places = [...places].sort((a, b) => a.name.localeCompare(b.name));
  return places;
}

router.get('/', (req, res) => {
  const placesData = getMergedPlacesData();
  res.json({
    placesData,
    places: allPlaces(placesData),
    categories: CATEGORIES,
    cities: CITIES,
    weekDays: WEEK_DAYS,
    seedReviews: SEED_REVIEWS,
    generatedAt: Date.now(),
  });
});

router.get('/places', (req, res) => {
  const placesData = getMergedPlacesData();
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 100));
  const places = filterPlaces(req.query, placesData);
  const offset = (page - 1) * pageSize;
  res.json({
    places: places.slice(offset, offset + pageSize),
    total: places.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(places.length / pageSize)),
  });
});

router.get('/places/:id', (req, res) => {
  const placesData = getMergedPlacesData();
  const { id } = req.params;
  const place = allPlaces(placesData).find(p => String(p.id) === String(id));
  if (!place) return res.status(404).json({ error: 'Place not found' });
  res.json({ place });
});

router.get('/cities', (req, res) => res.json({ cities: CITIES }));
router.get('/categories', (req, res) => res.json({ categories: CATEGORIES }));

module.exports = router;