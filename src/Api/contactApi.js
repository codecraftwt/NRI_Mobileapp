import apiClient, { normalizeApiError } from './client';

// POST /contact — public enquiry / custom request, no login needed.
// No serviceId = general enquiry; with one = enquiry about that service. For
// an is_custom_task service it becomes a free custom request, and stateId +
// cityId are then required. `phone` is the number without its dial code and
// `phoneCountry` the iso2 from /geo/countries. Throttled (429) at 5 per 10 min.
export async function sendContactRequest({ name, email, phoneCountry, phone, message, subject, serviceId, stateId, cityId }) {
  try {
    const response = await apiClient.post('/contact', {
      name,
      email,
      phone_country: phoneCountry,
      phone,
      message,
      ...(subject ? { subject } : {}),
      ...(serviceId ? { service_id: serviceId } : {}),
      ...(stateId ? { state_id: stateId } : {}),
      ...(cityId ? { city_id: cityId } : {}),
    });
    return { message: response.data?.message || null };
  } catch (error) {
    throw normalizeApiError(error);
  }
}
