/// Standard pagination metadata returned by the NestJS backend.
/// Matches Sprint 1 contract: { page, limit, total, totalPages, hasNextPage, hasPreviousPage }
class PaginationMeta {
  final int page;
  final int limit;
  final int total;
  final int totalPages;
  final bool hasNextPage;
  final bool hasPreviousPage;

  const PaginationMeta({
    required this.page,
    required this.limit,
    required this.total,
    required this.totalPages,
    required this.hasNextPage,
    required this.hasPreviousPage,
  });

  factory PaginationMeta.fromJson(Map<String, dynamic> json) {
    final page = (json['page'] as num?)?.toInt() ?? 1;
    final limit = (json['limit'] as num?)?.toInt() ?? 20;
    final total = (json['total'] as num?)?.toInt() ?? 0;
    final computedTotalPages =
        total == 0 ? 0 : (total / (limit > 0 ? limit : 20)).ceil();
    final totalPages = (json['totalPages'] as num?)?.toInt() ?? computedTotalPages;
    final hasNextPage = json['hasNextPage'] is bool
        ? json['hasNextPage'] as bool
        : page < totalPages;
    final hasPreviousPage = json['hasPreviousPage'] is bool
        ? json['hasPreviousPage'] as bool
        : page > 1;

    return PaginationMeta(
      page: page,
      limit: limit,
      total: total,
      totalPages: totalPages,
      hasNextPage: hasNextPage,
      hasPreviousPage: hasPreviousPage,
    );
  }

  factory PaginationMeta.empty() => const PaginationMeta(
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      );
}

/// Generic paginated API response wrapper.
class PaginatedResponse<T> {
  final List<T> data;
  final PaginationMeta meta;

  const PaginatedResponse({required this.data, required this.meta});
}
