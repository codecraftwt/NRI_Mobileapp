import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, ScrollView, TextInput, TouchableOpacity, ActivityIndicator, Modal, FlatList, KeyboardAvoidingView, Platform } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Header from '../../Components/Header';
import AppAlert, { useAppAlert } from '../../Components/AppAlert';
import { useCountries } from '../../Hooks/useCountries';
import { useStates } from '../../Hooks/useStates';
import { useCities } from '../../Hooks/useCities';
import { getServices } from '../../Api/catalogApi';
import { sendContactRequest } from '../../Api/contactApi';
import { typography } from '../../theme/typography';

const GENERAL_ENQUIRY = { key: 'general', label: 'General enquiry' };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// API field name → form field it should be shown under.
const API_FIELDS = {
  service_id: 'service', name: 'name', email: 'email', phone: 'phone', phone_country: 'phone',
  subject: 'subject', state_id: 'state', city_id: 'city', message: 'message',
};

// Searchable centered picker. Options are { key, label, icon?, hint? }.
function PickerModal({ visible, title, options, selectedKey, onSelect, onClose }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const filtered = q ? options.filter(o => `${o.label} ${o.hint || ''}`.toLowerCase().includes(q)) : options;
  const close = () => { setQuery(''); onClose(); };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={close} />
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>{title}</Text>
          <View style={styles.searchWrap}>
            <Icon name="search" size={20} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search..."
              placeholderTextColor="#94A3B8"
              value={query}
              onChangeText={setQuery}
            />
          </View>
          <FlatList
            data={filtered}
            keyExtractor={item => String(item.key)}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const active = item.key === selectedKey;
              return (
                <TouchableOpacity style={styles.modalOption} onPress={() => { onSelect(item); close(); }}>
                  {!!item.icon && <Text style={styles.flag}>{item.icon}</Text>}
                  <Text style={[styles.modalOptionText, active && styles.modalOptionTextActive]}>{item.label}</Text>
                  {!!item.hint && <Text style={styles.modalOptionHint}>{item.hint}</Text>}
                  {active && <Icon name="check-circle" size={20} color="#D94625" />}
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={<Text style={styles.emptyText}>No matches found.</Text>}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({ label, required, error, children }) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>{label}{required ? <Text style={styles.required}> *</Text> : null}</Text>
      {children}
      {!!error && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
}

function SelectBox({ value, placeholder, loading, disabled, hasError, onPress }) {
  return (
    <TouchableOpacity
      style={[styles.selectBox, (disabled || loading) && styles.disabled, hasError && styles.inputError]}
      disabled={disabled || loading}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Text style={[styles.selectText, !value && styles.placeholderText]} numberOfLines={1}>
        {loading ? 'Loading…' : value || placeholder}
      </Text>
      {loading
        ? <ActivityIndicator size="small" color="#D94625" />
        : <Icon name="keyboard-arrow-down" size={20} color="#94A3B8" />}
    </TouchableOpacity>
  );
}

// "Request a Quote" form for a signed-out guest (POST /contact). Guests have
// no ticket chat — our team's reply and price reach them by email.
function GuestQuoteRequest({ navigation, route }) {
  const { showAlert, alertProps } = useAppAlert();
  const [service, setService] = useState(route?.params?.service || null);
  const [services, setServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneIso, setPhoneIso] = useState('IN');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [stateVal, setStateVal] = useState('');
  const [city, setCity] = useState(null);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState({});
  const [picker, setPicker] = useState(null); // 'service' | 'country' | 'state' | 'city'
  const [submitting, setSubmitting] = useState(false);

  const { countries, failed: countriesFailed, retry: retryCountries } = useCountries();
  const { states, loading: loadingStates, failed: statesFailed, retry: retryStates } = useStates({ forCustomer: true });
  const { cities, loading: loadingCities, failed: citiesFailed, retry: retryCities } = useCities(stateVal);

  useEffect(() => {
    let cancelled = false;
    getServices()
      .then(list => { if (!cancelled) setServices(list); })
      .catch(() => {}) // optional field — the preselected service still works
      .finally(() => { if (!cancelled) setLoadingServices(false); });
    return () => { cancelled = true; };
  }, []);

  // Only one state is served today, so don't make the guest pick it.
  useEffect(() => {
    if (!stateVal && states.length === 1) setStateVal(states[0].name);
  }, [states, stateVal]);

  const needsLocation = !!service?.isCustomTask;
  const stateId = states.find(s => s.name === stateVal)?.id ?? null;
  const country = countries.find(c => c.isoCode === phoneIso);
  const dialCode = country?.phoneCode || (phoneIso === 'IN' ? '91' : '');

  const clearError = (field) => setErrors(prev => (prev[field] ? { ...prev, [field]: null } : prev));
  const edit = (field, setter) => (value) => { setter(value); clearError(field); };

  const pickers = {
    service: {
      title: 'Service',
      options: [GENERAL_ENQUIRY, ...(services.length ? services : service ? [service] : []).map(s => ({ key: s.id, label: s.name, item: s }))],
      selectedKey: service?.id ?? GENERAL_ENQUIRY.key,
      onSelect: o => { setService(o.item || null); clearError('service'); },
    },
    country: {
      title: 'Select Country Code',
      options: countries.map(c => ({ key: c.isoCode, label: c.name, icon: c.flagEmoji || '🌐', hint: c.phoneCode ? `+${c.phoneCode}` : '' })),
      selectedKey: phoneIso,
      onSelect: o => { setPhoneIso(o.key); clearError('phone'); },
    },
    state: {
      title: 'State in India',
      options: states.map(s => ({ key: s.id, label: s.name })),
      selectedKey: stateId,
      onSelect: o => {
        if (o.label !== stateVal) { setStateVal(o.label); setCity(null); }
        clearError('state');
        clearError('city');
      },
    },
    city: {
      title: 'City',
      options: cities.map(c => ({ key: c.id, label: c.name })),
      selectedKey: city?.key,
      onSelect: o => { setCity(o); clearError('city'); },
    },
  };

  const validate = () => {
    const next = {};
    if (!name.trim()) next.name = 'Please enter your name.';
    if (!EMAIL_RE.test(email.trim())) next.email = 'Please enter a valid email address.';
    if (!phone) next.phone = 'Please enter your phone number.';
    else if (phoneIso === 'IN' && phone.length !== 10) next.phone = 'Please enter a 10-digit number.';
    if (needsLocation && !stateId) next.state = 'Please choose a state.';
    if (needsLocation && !city) next.city = 'Please choose a city.';
    if (!message.trim()) next.message = 'Please tell us what you need.';
    return next;
  };

  const handleSubmit = async () => {
    if (submitting) return;
    const invalid = validate();
    setErrors(invalid);
    if (Object.keys(invalid).length) return;

    setSubmitting(true);
    try {
      const result = await sendContactRequest({
        name: name.trim(),
        email: email.trim(),
        phoneCountry: phoneIso,
        phone,
        subject: subject.trim(),
        message: message.trim(),
        serviceId: service?.id,
        stateId: needsLocation ? stateId : null,
        cityId: needsLocation ? city.key : null,
      });
      showAlert(
        'Request Sent',
        result.message || 'Thank you. Our team will reply to you by email.',
        [{ text: 'OK', onPress: () => navigation.goBack() }]
      );
    } catch (error) {
      const fieldErrors = {};
      Object.entries(error?.errors || {}).forEach(([key, value]) => {
        const field = API_FIELDS[key];
        if (field && !fieldErrors[field]) fieldErrors[field] = Array.isArray(value) ? value[0] : value;
      });
      setErrors(fieldErrors);
      // Includes the 429 throttle, whose message is meant for the user.
      showAlert('Could Not Send', error?.message || 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const retryLink = (text, onPress) => (
    <TouchableOpacity onPress={onPress}><Text style={styles.errorText}>{text}</Text></TouchableOpacity>
  );

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Header navigation={navigation} title="Request a Quote" showBack />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Field label="Service (optional)" error={errors.service}>
            <SelectBox
              value={service?.name || GENERAL_ENQUIRY.label}
              loading={loadingServices && !service}
              hasError={!!errors.service}
              onPress={() => setPicker('service')}
            />
          </Field>

          <Field label="Name" required error={errors.name}>
            <TextInput
              style={[styles.input, errors.name && styles.inputError]}
              value={name}
              onChangeText={edit('name', setName)}
              autoCapitalize="words"
              autoComplete="name"
            />
          </Field>

          <Field label="Email" required error={errors.email}>
            <TextInput
              style={[styles.input, errors.email && styles.inputError]}
              value={email}
              onChangeText={edit('email', setEmail)}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
            />
          </Field>

          <Field label="Phone" required error={errors.phone}>
            <View style={[styles.phoneBox, errors.phone && styles.inputError]}>
              <TouchableOpacity style={styles.dialBtn} activeOpacity={0.7} onPress={() => setPicker('country')}>
                <Text style={styles.flag}>{country?.flagEmoji || (phoneIso === 'IN' ? '🇮🇳' : '🌐')}</Text>
                <Text style={styles.dialText}>{dialCode ? `+${dialCode}` : ''}</Text>
                <Icon name="arrow-drop-down" size={20} color="#64748B" />
              </TouchableOpacity>
              <TextInput
                style={styles.phoneInput}
                placeholder={phoneIso === 'IN' ? '10-digit number' : 'Phone number'}
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={v => edit('phone', setPhone)(v.replace(/\D/g, ''))}
              />
            </View>
            {phoneIso === 'IN' && !errors.phone && <Text style={styles.hint}>India (+91): 10 digits</Text>}
            {countriesFailed && retryLink("Couldn't load country codes. Tap to retry.", retryCountries)}
          </Field>

          <Field label="Subject (optional)" error={errors.subject}>
            <TextInput
              style={[styles.input, errors.subject && styles.inputError]}
              value={subject}
              onChangeText={edit('subject', setSubject)}
            />
          </Field>

          {/* Only a custom request needs a location. */}
          {needsLocation && (
            <>
              <Field label="State in India" required error={errors.state}>
                <SelectBox
                  value={stateVal}
                  placeholder="Choose a state"
                  loading={loadingStates}
                  hasError={!!errors.state}
                  onPress={() => setPicker('state')}
                />
                {statesFailed && retryLink("Couldn't load states. Tap to retry.", retryStates)}
              </Field>
              <Field label="City" required error={errors.city}>
                <SelectBox
                  value={city?.label}
                  placeholder={stateVal ? 'Choose a city' : 'Choose a state first'}
                  disabled={!stateVal}
                  loading={loadingCities}
                  hasError={!!errors.city}
                  onPress={() => setPicker('city')}
                />
                {citiesFailed && retryLink("Couldn't load cities. Tap to retry.", retryCities)}
              </Field>
            </>
          )}

          <Field label="What do you need?" required error={errors.message}>
            <TextInput
              style={[styles.input, styles.textArea, errors.message && styles.inputError]}
              multiline
              value={message}
              onChangeText={edit('message', setMessage)}
            />
          </Field>

          <TouchableOpacity
            style={[styles.submitBtn, submitting && styles.disabled]}
            disabled={submitting}
            onPress={handleSubmit}
            activeOpacity={0.9}
          >
            {submitting ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.submitBtnText}>Send Request</Text>}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {!!picker && <PickerModal visible {...pickers[picker]} onClose={() => setPicker(null)} />}
      <AppAlert {...alertProps} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FDFBF7' },
  scrollContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 60 },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 20, padding: 20, gap: 18, borderWidth: 1, borderColor: '#F1F5F9',
    shadowColor: '#64748B', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.08, shadowRadius: 16, elevation: 3,
  },
  fieldWrap: { gap: 8 },
  label: { fontSize: 14, fontFamily: typography.labelMedium.fontFamily, color: '#0F172A' },
  required: { color: '#D94625' },
  hint: { fontSize: 12, color: '#64748B' },
  errorText: { fontSize: 12, color: '#DC2626' },
  input: {
    borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 14, paddingHorizontal: 16, height: 52,
    fontSize: 15, color: '#0F172A', backgroundColor: '#F8FAFC',
  },
  inputError: { borderColor: '#DC2626' },
  textArea: { height: 140, paddingVertical: 14, textAlignVertical: 'top' },
  disabled: { opacity: 0.6 },

  selectBox: {
    flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 14,
    paddingHorizontal: 16, height: 52, backgroundColor: '#F8FAFC',
  },
  selectText: { flex: 1, fontSize: 15, color: '#0F172A' },
  placeholderText: { color: '#94A3B8' },

  phoneBox: {
    flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 14,
    height: 52, backgroundColor: '#F8FAFC', overflow: 'hidden',
  },
  dialBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: '100%', paddingLeft: 14, paddingRight: 8,
    borderRightWidth: 1, borderRightColor: '#E2E8F0',
  },
  flag: { fontSize: 20, color: '#0F172A' },
  dialText: { fontSize: 15, color: '#0F172A' },
  phoneInput: { flex: 1, height: '100%', paddingHorizontal: 14, fontSize: 15, color: '#0F172A' },

  submitBtn: { backgroundColor: '#D94625', borderRadius: 999, height: 52, justifyContent: 'center', alignItems: 'center', marginTop: 4 },
  submitBtnText: { color: '#FFFFFF', fontSize: 15, fontFamily: typography.labelMedium.fontFamily },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
  modalCard: { width: '100%', maxWidth: 420, maxHeight: '78%', backgroundColor: '#FFFFFF', borderRadius: 24, paddingTop: 18, paddingBottom: 12, overflow: 'hidden' },
  modalTitle: { fontSize: 16, fontFamily: typography.h4.fontFamily, color: '#1E293B', textAlign: 'center' },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F8FAFC', marginHorizontal: 20, marginVertical: 12,
    borderRadius: 12, paddingHorizontal: 12, height: 48, borderWidth: 1, borderColor: '#E2E8F0',
  },
  searchInput: { flex: 1, fontSize: 15, color: '#1E293B', height: '100%' },
  modalOption: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingVertical: 16,
    borderBottomWidth: 1, borderBottomColor: '#F8FAFC',
  },
  modalOptionText: { flex: 1, fontSize: 15, color: '#334155' },
  modalOptionTextActive: { color: '#D94625', fontFamily: typography.labelMedium.fontFamily },
  modalOptionHint: { fontSize: 14, color: '#64748B' },
  emptyText: { textAlign: 'center', color: '#94A3B8', paddingVertical: 24 },
});

export default GuestQuoteRequest;
