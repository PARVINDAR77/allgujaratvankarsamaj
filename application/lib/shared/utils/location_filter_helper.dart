/// Shared location and text filter helpers used across all community sections
/// (Matrimony, Government Employees, Private & Business Employees, Samaj Services,
/// Family Directory, Pargana Overview, Samaj Ratna, Samaj Super Stars, Birthdays).
class LocationFilterHelper {
  static const Map<String, List<String>> districtAliases = {
    'ahmedabad': ['Ahmedabad', 'Ahemdabad', 'Ahmedavad', 'Ahmadabad', 'અમદાવાદ'],
    'sabarkantha': ['Sabarkantha', 'Sabar Kantha', 'Sabrkantha', 'સાબરકાંઠા'],
    'banaskantha': ['Banaskantha', 'Banas Kantha', 'બનાસકાંઠા'],
    'mehsana': ['Mehsana', 'Mahesana', 'મહેસાણા'],
    'gandhinagar': ['Gandhinagar', 'ગાંધીનગર'],
    'aravalli': ['Aravalli', 'Arvalli', 'અરવલ્લી'],
    'surat': ['Surat', 'સુરત'],
    'vadodara': ['Vadodara', 'Baroda', 'વડોદરા'],
    'rajkot': ['Rajkot', 'રાજકોટ'],
    'anand': ['Anand', 'આણંદ'],
    'kheda': ['Kheda', 'ખેડા'],
    'patan': ['Patan', 'પાટણ'],
    'bhavnagar': ['Bhavnagar', 'ભાવનગર'],
    'jamnagar': ['Jamnagar', 'જામનગર'],
    'junagadh': ['Junagadh', 'જૂનાગઢ'],
    'kutch': ['Kutch', 'Kachchh', 'કચ્છ'],
    'bharuch': ['Bharuch', 'ભરૂચ'],
    'navsari': ['Navsari', 'નવસારી'],
    'valsad': ['Valsad', 'વલસાડ'],
    'surendranagar': ['Surendranagar', 'સુરેન્દ્રનગર'],
    'panchmahal': ['Panchmahal', 'Panchmahals', 'પંચમહાલ'],
    'dahod': ['Dahod', 'દાહોદ'],
    'amreli': ['Amreli', 'અમરેલી'],
    'morbi': ['Morbi', 'મોરબી'],
    'mahisagar': ['Mahisagar', 'મહીસાગર'],
    'chhota udaipur': ['Chhota Udaipur', 'છોટા ઉદેપુર'],
    'gir somnath': ['Gir Somnath', 'ગીર સોમનાથ'],
    'botad': ['Botad', 'બોટાદ'],
    'devbhoomi dwarka': ['Devbhoomi Dwarka', 'Dwarka', 'દેવભૂમિ દ્વારકા'],
    'porbandar': ['Porbandar', 'પોરબંદર'],
    'narmada': ['Narmada', 'નર્મદા'],
    'tapi': ['Tapi', 'તાપી'],
    'dang': ['Dang', 'Dangs', 'ડાંગ'],
    'himmatnagar': ['Himmatnagar', 'Himatnagar', 'હિંમતનગર', 'હિમતનગર'],
    'idar': ['Idar', 'ઇડર', 'ઈડર'],
    'modasa': ['Modasa', 'મોડાસા'],
    'palanpur': ['Palanpur', 'પાલનપુર'],
    'deesa': ['Deesa', 'ડીસા'],
    'visnagar': ['Visnagar', 'વિસનગર'],
    'kalol': ['Kalol', 'કલોલ'],
    'nadiad': ['Nadiad', 'નડિયાદ'],
    'godhra': ['Godhra', 'ગોધરા'],
    'bhuj': ['Bhuj', 'ભુજ'],
    'vapi': ['Vapi', 'વાપી'],
  };

  /// Removes parenthetical Gujarati/English suffixes like "Ahmedabad (અમદાવાદ)" -> "Ahmedabad".
  static String stripParentheses(String raw) {
    return raw.replaceAll(RegExp(r'\s*\([^)]*\)'), '').trim();
  }

  /// Returns true when the value represents an unselected / wildcard option.
  static bool isWildcard(String? raw) {
    if (raw == null) return true;
    final stripped = stripParentheses(raw).toLowerCase();
    return stripped.isEmpty ||
        stripped == 'all' ||
        stripped == 'any' ||
        stripped == 'all gujarat' ||
        stripped.startsWith('select ');
  }

  /// Expands a location filter label into normalized lowercase search aliases
  /// covering English spelling variants, Gujarati translations, and slash-separated values.
  static List<String> expandLocationTerms(String? rawFilter) {
    if (isWildcard(rawFilter)) return const [];
    final trimmed = rawFilter!.trim();
    final strippedAll = stripParentheses(trimmed);
    final terms = <String>{};

    for (final rawPart in strippedAll.split('/')) {
      final part = rawPart.trim();
      if (part.isEmpty) continue;
      final lower = part.toLowerCase();
      terms.add(lower);

      if (districtAliases.containsKey(lower)) {
        for (final alias in districtAliases[lower]!) {
          terms.add(alias.toLowerCase());
        }
      } else {
        for (final aliasList in districtAliases.values) {
          if (aliasList.any((a) => a.toLowerCase() == lower)) {
            for (final alias in aliasList) {
              terms.add(alias.toLowerCase());
            }
            break;
          }
        }
      }
    }

    // Also include Gujarati / alternate terms inside parentheses if meaningful
    final parenMatch = RegExp(r'\(([^)]+)\)').firstMatch(trimmed);
    if (parenMatch != null) {
      final innerRaw = parenMatch.group(1) ?? '';
      for (final part in innerRaw.split('/')) {
        final clean = part.trim().toLowerCase();
        if (clean.length >= 2 &&
            clean != 'all' &&
            clean != 'any' &&
            !clean.contains('તમામ') &&
            !clean.contains('બધા')) {
          terms.add(clean);
        }
      }
    }

    return terms.toList();
  }

  /// Checks whether any of [candidateFields] matches [selectedLocation] using
  /// case-insensitive, bilingual, and spelling-alias-aware comparison.
  static bool matchesLocation(
    String? selectedLocation,
    Iterable<String?> candidateFields,
  ) {
    final terms = expandLocationTerms(selectedLocation);
    if (terms.isEmpty) return true;

    final haystack = candidateFields
        .whereType<String>()
        .where((s) => s.trim().isNotEmpty)
        .join(' ')
        .toLowerCase();
    if (haystack.isEmpty) return false;

    for (final term in terms) {
      if (haystack.contains(term)) return true;
    }
    return false;
  }

  /// Checks whether all whitespace-separated tokens in [rawQuery] appear in
  /// at least one of [candidateFields] (trimmed and case-insensitive).
  static bool matchesSearchQuery(
    String? rawQuery,
    Iterable<String?> candidateFields,
  ) {
    final q = (rawQuery ?? '').trim().toLowerCase();
    if (q.isEmpty) return true;

    final tokens = q.split(RegExp(r'\s+')).where((t) => t.isNotEmpty).toList();
    if (tokens.isEmpty) return true;

    final haystack = candidateFields
        .whereType<String>()
        .where((s) => s.trim().isNotEmpty)
        .join(' ')
        .toLowerCase();
    if (haystack.isEmpty) return false;

    return tokens.every((token) => haystack.contains(token));
  }
}
