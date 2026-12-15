import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../shared/models/profile_model.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_failure.dart';
import '../../../shared/models/pagination_meta.dart';
import '../../auth/providers/auth_provider.dart';
import '../data/datasources/profile_remote_data_source.dart';
import '../data/repositories/profile_repository.dart';

final profileRemoteDataSourceProvider = Provider<ProfileRemoteDataSource>((ref) {
  final dio = ref.watch(apiClientProvider);
  return ProfileRemoteDataSource(dio);
});

final profileRepositoryProvider = Provider<ProfileRepository>((ref) {
  final remote = ref.watch(profileRemoteDataSourceProvider);
  return ProfileRepository(remote);
});

class ProfileState {
  final bool isLoading;
  final bool isLoadingNextPage;
  final List<ProfileModel> profiles;
  final PaginationMeta? meta;
  final ApiFailure? error;
  final String? activeGender;
  final String? activeSearch;
  final int filterRevision;

  ProfileState({
    this.isLoading = false,
    this.isLoadingNextPage = false,
    this.profiles = const [],
    this.meta,
    this.error,
    this.activeGender,
    this.activeSearch,
    this.filterRevision = 0,
  });

  ProfileState copyWith({
    bool? isLoading,
    bool? isLoadingNextPage,
    List<ProfileModel>? profiles,
    PaginationMeta? meta,
    ApiFailure? error,
    String? activeGender,
    String? activeSearch,
    int? filterRevision,
    bool clearMeta = false,
  }) {
    return ProfileState(
      isLoading: isLoading ?? this.isLoading,
      isLoadingNextPage: isLoadingNextPage ?? this.isLoadingNextPage,
      profiles: profiles ?? this.profiles,
      meta: clearMeta ? null : (meta ?? this.meta),
      error: error,
      activeGender: activeGender ?? this.activeGender,
      activeSearch: activeSearch ?? this.activeSearch,
      filterRevision: filterRevision ?? this.filterRevision,
    );
  }
}

class ProfileNotifier extends StateNotifier<ProfileState> {
  static const int defaultPageSize = 15;

  final ProfileRepository _repository;

  // Monotonically increasing request sequence ID to ignore stale out-of-order responses
  int _requestId = 0;
  int _currentPage = 1;

  // Filter states
  String? _searchQuery;
  String? _gender;
  String? _status;
  String? _maritalStatus;
  int? _minAge;
  int? _maxAge;
  String? _district;
  String? _taluka;
  String? _pargana;
  String? _education;
  String? _religion;
  String? _annualIncome;
  String? _motherTongue;
  String? _bloodGroup;
  bool? _isAbroad;
  String? _pwbdCategory;
  String? _occupationCategory;

  String? get currentGender => _gender;
  String? get currentSearch => _searchQuery;

  ProfileNotifier(this._repository) : super(ProfileState(isLoading: true)) {
    // Only run initial default fetch if no screen has called updateFilters() before the microtask executes
    Future.microtask(() {
      if (_requestId == 0) {
        fetchFirstPage();
      }
    });
  }

  Future<void> updateFilters({
    String? search,
    String? gender,
    String? status,
    String? maritalStatus,
    int? minAge,
    int? maxAge,
    String? districtId,
    String? district,
    String? taluka,
    String? pargana,
    String? education,
    String? religion,
    String? annualIncome,
    String? motherTongue,
    String? bloodGroup,
    bool? isAbroad,
    String? pwbdCategory,
    String? occupationCategory,
    bool isExternalReset = false,
  }) async {
    _searchQuery = search;
    _gender = gender;
    _status = status;
    _maritalStatus = maritalStatus ?? status;
    _minAge = minAge;
    _maxAge = maxAge;
    _district = (district != null && district.isNotEmpty) ? district : districtId;
    _taluka = taluka;
    _pargana = pargana;
    _education = education;
    _religion = religion;
    _annualIncome = annualIncome;
    _motherTongue = motherTongue;
    _bloodGroup = bloodGroup;
    _isAbroad = isAbroad;
    _pwbdCategory = pwbdCategory;
    _occupationCategory = occupationCategory;
    _currentPage = 1;

    state = state.copyWith(
      isLoading: true,
      isLoadingNextPage: false,
      profiles: [],
      clearMeta: true,
      error: null,
      activeGender: gender ?? '',
      activeSearch: search ?? '',
      filterRevision: isExternalReset ? state.filterRevision + 1 : state.filterRevision,
    );
    await goToPage(1);
  }

  Future<void> fetchFirstPage() async {
    await goToPage(1);
  }

  Future<void> fetchCurrentPage() async {
    await goToPage(_currentPage);
  }

  Future<void> goToPage(int page) async {
    final safePage = page < 1 ? 1 : page;
    final reqId = ++_requestId;
    _currentPage = safePage;

    state = state.copyWith(
      isLoading: true,
      isLoadingNextPage: false,
      error: null,
      activeGender: _gender ?? '',
      activeSearch: _searchQuery ?? '',
    );

    try {
      final isExplicitMarried = _maritalStatus == 'MARRIED';
      final result = await _repository.getProfiles(
        page: safePage,
        limit: defaultPageSize,
        search: _searchQuery,
        gender: _gender,
        status: _status,
        maritalStatus: _maritalStatus,
        minAge: _minAge,
        maxAge: _maxAge,
        district: _district,
        taluka: _taluka,
        pargana: _pargana,
        education: _education,
        religion: _religion,
        annualIncome: _annualIncome,
        motherTongue: _motherTongue,
        bloodGroup: _bloodGroup,
        isAbroad: _isAbroad,
        pwbdCategory: _pwbdCategory,
        occupationCategory: _occupationCategory,
        showInMatrimony: isExplicitMarried ? null : true,
      );

      // Discard stale out-of-order response
      if (reqId != _requestId) return;

      state = state.copyWith(
        isLoading: false,
        isLoadingNextPage: false,
        profiles: result.profiles,
        meta: result.meta,
        error: null,
      );
    } on ApiFailure catch (e) {
      if (reqId != _requestId) return;
      state = state.copyWith(isLoading: false, isLoadingNextPage: false, error: e);
    } catch (e) {
      if (reqId != _requestId) return;
      state = state.copyWith(
        isLoading: false,
        isLoadingNextPage: false,
        error: ApiFailure(type: ApiFailureType.unknown, message: e.toString()),
      );
    }
  }

  Future<void> fetchNextPage() async {
    if (state.isLoading || state.isLoadingNextPage || state.meta == null || !state.meta!.hasNextPage) {
      return;
    }

    final reqId = ++_requestId;
    final nextPage = state.meta!.page + 1;
    state = state.copyWith(isLoadingNextPage: true, error: null);
    try {
      final isExplicitMarried = _maritalStatus == 'MARRIED';
      final result = await _repository.getProfiles(
        page: nextPage,
        limit: state.meta!.limit > 0 ? state.meta!.limit : defaultPageSize,
        search: _searchQuery,
        gender: _gender,
        status: _status,
        maritalStatus: _maritalStatus,
        minAge: _minAge,
        maxAge: _maxAge,
        district: _district,
        taluka: _taluka,
        pargana: _pargana,
        education: _education,
        religion: _religion,
        annualIncome: _annualIncome,
        motherTongue: _motherTongue,
        bloodGroup: _bloodGroup,
        isAbroad: _isAbroad,
        pwbdCategory: _pwbdCategory,
        occupationCategory: _occupationCategory,
        showInMatrimony: isExplicitMarried ? null : true,
      );

      if (reqId != _requestId) return;

      _currentPage = nextPage;
      final existingIds = state.profiles.map((p) => p.id).toSet();
      final dedupedNew = result.profiles.where((p) => !existingIds.contains(p.id)).toList();

      state = state.copyWith(
        isLoadingNextPage: false,
        profiles: [...state.profiles, ...dedupedNew],
        meta: result.meta,
        error: null,
      );
    } on ApiFailure catch (e) {
      if (reqId != _requestId) return;
      state = state.copyWith(isLoadingNextPage: false, error: e);
    } catch (e) {
      if (reqId != _requestId) return;
      state = state.copyWith(
        isLoadingNextPage: false,
        error: ApiFailure(type: ApiFailureType.unknown, message: e.toString()),
      );
    }
  }
}

final profileNotifierProvider = StateNotifierProvider<ProfileNotifier, ProfileState>((ref) {
  final repository = ref.watch(profileRepositoryProvider);
  return ProfileNotifier(repository);
});

final myProfileProvider = FutureProvider<ProfileModel>((ref) async {
  final authState = ref.watch(authNotifierProvider);
  if (!authState.isAuthenticated) {
    throw const ApiFailure(type: ApiFailureType.unauthorized, message: 'Not authenticated');
  }
  final repository = ref.watch(profileRepositoryProvider);
  return await repository.getMyProfile();
});

final profileCompletenessProvider = FutureProvider<Map<String, dynamic>>((ref) async {
  final repository = ref.watch(profileRepositoryProvider);
  return await repository.getProfileCompleteness();
});

final candidateProfileByIdProvider = FutureProvider.family<ProfileModel, String>((ref, id) async {
  final repository = ref.watch(profileRepositoryProvider);
  return await repository.getProfileById(id);
});

final privateProfilesProvider = FutureProvider<List<ProfileModel>>((ref) async {
  final repository = ref.watch(profileRepositoryProvider);
  try {
    final firstPage = await repository.getProfiles(
      page: 1,
      limit: 100,
      occupationCategory: 'PRIVATE_BUSINESS',
    );
    final allProfiles = List<ProfileModel>.from(firstPage.profiles);
    final totalPages = firstPage.meta.totalPages.clamp(1, 10);
    if (totalPages > 1) {
      final remaining = await Future.wait(
        List.generate(
          totalPages - 1,
          (i) => repository
              .getProfiles(
                page: i + 2,
                limit: 100,
                occupationCategory: 'PRIVATE_BUSINESS',
              )
              .then((res) => res.profiles)
              .catchError((_) => <ProfileModel>[]),
        ),
      );
      final seenIds = allProfiles.map((p) => p.id).toSet();
      for (final pageList in remaining) {
        for (final profile in pageList) {
          if (seenIds.add(profile.id)) {
            allProfiles.add(profile);
          }
        }
      }
    }
    return allProfiles;
  } catch (_) {
    return [];
  }
});

