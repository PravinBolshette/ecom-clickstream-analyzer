// ==============================================================================
//  Hadoop Clickstream Analytics — Client API Service
//  File: src/services/api.js
// ==============================================================================

const API_BASE = import.meta.env.VITE_API || (typeof window !== 'undefined' && window.location.port === '5173' ? 'http://localhost:4000' : '');

async function fetchJson(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;
  const token = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('clickstream_token') : null;
  const headers = {
    ...(options.headers || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
  const response = await fetch(url, { ...options, headers });
  if (response.status === 401) {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('clickstream_token');
      sessionStorage.removeItem('clickstream_user');
    }
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.location.replace('/login');
    }
    throw new Error('Authentication required');
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${endpoint}`);
  }
  return response.json();
}

export async function fetchSummary() {
  return fetchJson('/api/summary');
}

export async function fetchCategories() {
  return fetchJson('/api/categories');
}

export async function fetchProducts(params = {}) {
  const q = new URLSearchParams();
  if (params.category && params.category !== 'All') q.set('category', params.category);
  if (params.quadrant && params.quadrant !== 'All') q.set('quadrant', params.quadrant);
  if (params.wRev !== undefined) q.set('wRev', params.wRev);
  if (params.wV2c !== undefined) q.set('wV2c', params.wV2c);
  if (params.wC2p !== undefined) q.set('wC2p', params.wC2p);
  const queryStr = q.toString() ? `?${q.toString()}` : '';
  return fetchJson(`/api/products${queryStr}`);
}

export async function fetchDevices() {
  return fetchJson('/api/devices');
}

export async function fetchLocations() {
  return fetchJson('/api/locations');
}

export async function fetchHourly() {
  return fetchJson('/api/hourly');
}

export async function fetchFunnel() {
  return fetchJson('/api/funnel');
}

export async function fetchCluster() {
  return fetchJson('/api/cluster');
}

export async function fetchInsightsProducts(params = {}) {
  const q = new URLSearchParams();
  if (params.wRev !== undefined) q.set('wRev', params.wRev);
  if (params.wV2c !== undefined) q.set('wV2c', params.wV2c);
  if (params.wC2p !== undefined) q.set('wC2p', params.wC2p);
  const queryStr = q.toString() ? `?${q.toString()}` : '';
  return fetchJson(`/api/insights/products${queryStr}`);
}

export async function fetchInsightsPairs(params = {}) {
  const q = new URLSearchParams();
  if (params.minSupport !== undefined) q.set('minSupport', params.minSupport);
  const queryStr = q.toString() ? `?${q.toString()}` : '';
  return fetchJson(`/api/insights/pairs${queryStr}`);
}

export async function fetchInsightsCustomers() {
  return fetchJson('/api/insights/customers');
}

export async function fetchInsightsTimeLocation() {
  return fetchJson('/api/insights/time-location');
}

export async function fetchInsightsQuality() {
  return fetchJson('/api/insights/quality');
}

export async function fetchInsightsRecommendations() {
  return fetchJson('/api/insights/recommendations');
}

export async function fetchRecommendations() {
  return fetchJson('/api/recommendations');
}

export async function fetchSla() {
  return fetchJson('/api/sla');
}

export async function fetchCostEstimate() {
  return fetchJson('/api/cost-estimate');
}

export async function fetchPipeline() {
  return fetchJson('/api/pipeline');
}

export async function fetchHistory() {
  return fetchJson('/api/history');
}
