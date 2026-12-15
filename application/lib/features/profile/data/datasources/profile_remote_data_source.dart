import 'package:dio/dio.dart';
import '../../../../core/network/api_failure.dart';

class ProfileRemoteDataSource {
  final Dio _dio;

  ProfileRemoteDataSource(this._dio);

  Future<Map<String, dynamic>> getReferenceData() async {
    try {
      final response = await _dio.get('/profiles/reference-data');
      return response.data as Map<String, dynamic>;
    } on DioException catch (e) {
      throw _mapDioException(e);
    }
  }

  Future<Map<String, dynamic>> getProfiles({
    int page = 1,
    int limit = 20,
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
    bool? showInMatrimony,
  }) async {
    try {
      final queryParams = <String, dynamic>{
        'page': page,
        'limit': limit,
      };

      if (search != null && search.isNotEmpty) queryParams['search'] = search;
      if (gender != null && gender.isNotEmpty) queryParams['gender'] = gender;
      final effectiveMarital = maritalStatus ?? (status != null && ['NEVER_MARRIED', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED'].contains(status) ? status : null);
      if (effectiveMarital != null && effectiveMarital.isNotEmpty) {
        queryParams['maritalStatus'] = effectiveMarital;
      }
      if (status != null && status.isNotEmpty && !['NEVER_MARRIED', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED'].contains(status)) {
        queryParams['status'] = status;
      }
      if (minAge != null) queryParams['ageMin'] = minAge;
      if (maxAge != null) queryParams['ageMax'] = maxAge;
      final effectiveDistrict = (district != null && district.isNotEmpty) ? district : districtId;
      if (effectiveDistrict != null && effectiveDistrict.isNotEmpty) {
        queryParams['district'] = effectiveDistrict;
      }
      if (taluka != null && taluka.isNotEmpty) queryParams['taluka'] = taluka;
      if (pargana != null && pargana.isNotEmpty) queryParams['pargana'] = pargana;
      if (education != null && education.isNotEmpty) queryParams['education'] = education;
      if (religion != null && religion.isNotEmpty) queryParams['religion'] = religion;
      if (annualIncome != null && annualIncome.isNotEmpty) queryParams['annualIncome'] = annualIncome;
      if (motherTongue != null && motherTongue.isNotEmpty) queryParams['motherTongue'] = motherTongue;
      if (bloodGroup != null && bloodGroup.isNotEmpty) queryParams['bloodGroup'] = bloodGroup;
      if (isAbroad != null) queryParams['isAbroad'] = isAbroad.toString();
      if (pwbdCategory != null && pwbdCategory.isNotEmpty) queryParams['pwbdCategory'] = pwbdCategory;
      if (occupationCategory != null && occupationCategory.isNotEmpty) queryParams['occupationCategory'] = occupationCategory;
      if (showInMatrimony != null) queryParams['showInMatrimony'] = showInMatrimony.toString();

      final response = await _dio.get('/profiles', queryParameters: queryParams);
      return response.data;
    } on DioException catch (e) {
      throw _mapDioException(e);
    }
  }

  Future<Map<String, dynamic>> getMyProfile() async {
    try {
      final response = await _dio.get('/profiles/me');
      return response.data;
    } on DioException catch (e) {
      throw _mapDioException(e);
    }
  }

  Future<Map<String, dynamic>> getProfileById(String id) async {
    try {
      final response = await _dio.get('/profiles/$id');
      return response.data;
    } on DioException catch (e) {
      throw _mapDioException(e);
    }
  }

  Future<Map<String, dynamic>> createProfile(Map<String, dynamic> data) async {
    try {
      final response = await _dio.post('/profiles', data: data);
      return response.data;
    } on DioException catch (e) {
      throw _mapDioException(e);
    }
  }

  Future<Map<String, dynamic>> updateMyProfile(Map<String, dynamic> data) async {
    try {
      final response = await _dio.patch('/profiles/me', data: data);
      return response.data;
    } on DioException catch (e) {
      throw _mapDioException(e);
    }
  }

  Future<Map<String, dynamic>> getProfileCompleteness() async {
    try {
      final response = await _dio.get('/profiles/completeness');
      return response.data;
    } on DioException catch (e) {
      throw _mapDioException(e);
    }
  }

  ApiFailure _mapDioException(DioException e) {
    if (e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.receiveTimeout) {
      return const ApiFailure(type: ApiFailureType.networkTimeout, message: 'Connection timed out.');
    }
    final statusCode = e.response?.statusCode;
    if (statusCode != null) {
      final data = e.response?.data;
      String? messageString;
      if (data is Map<String, dynamic>) {
        if (data['errors'] is List && (data['errors'] as List).isNotEmpty) {
          messageString = (data['errors'] as List).join('\n');
        } else if (data['message'] != null) {
          messageString = data['message'] is List
              ? (data['message'] as List).join('\n')
              : data['message'].toString();
        }
      }
      return ApiFailure.fromStatusCode(statusCode, messageString);
    }
    return ApiFailure(type: ApiFailureType.unknown, message: e.message ?? 'An unexpected error occurred.');
  }
}
