const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "/api/v1";

function getAuthHeaders(): Record<string, string> {
  const token = typeof window !== "undefined"
    ? localStorage.getItem("adminToken")
    : null;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

async function adminFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const finalOptions: RequestInit = {
    ...options,
    credentials: "include",
    headers: {
      ...getAuthHeaders(),
      ...(options.headers || {}),
    }
  };
  const res = await fetch(url, finalOptions);
  if (res.status === 401 && typeof window !== "undefined") {
    localStorage.removeItem("adminToken");
    window.location.replace("/admin/login");
  }
  return res;
}

async function checkResponse(res: Response, defaultMessage: string) {
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    const msg = Array.isArray(errorData.errors) && errorData.errors.length
      ? errorData.errors.join(", ")
      : errorData.message || `${defaultMessage} (Status: ${res.status})`;
    throw new Error(msg);
  }
  return res.json();
}

export interface DashboardStats {
  totalUsers: number;
  activeProfiles: number;
  totalMatches: number;
  pendingVerifications: number;
  openReports: number;
  totalSuccessStories: number;
  activeGovtEmployees: number;
  genderBreakdown: { MALE: number; FEMALE: number; OTHER: number };
  monthlyGrowth: Array<{ month: string; users: number; profiles: number }>;
  parganaBreakdown: Array<{ name: string; count: number; percentage: number }>;
  recentActivities: Array<{ id: string; icon: string; title: string; user: string; time: string; status: string }>;
  recentUsers: Array<{ id: string; name: string; email: string; phone: string; pargana: string; status: string; role: string; createdAt: string }>;
  recentVerifications: Array<{ id: string; name: string; type: string; status: string; date: string }>;
}


export interface AdminSubAdminItem {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  status: "ACTIVE" | "INACTIVE";
  permissions: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface CreateSubAdminDto {
  name: string;
  email: string;
  phone?: string;
  password: string;
  role?: "SUPER_ADMIN" | "SUB_ADMIN" | "ADMIN";
  permissions: string[];
}

export interface UpdateSubAdminDto {
  name?: string;
  phone?: string;
  password?: string;
  status?: "ACTIVE" | "INACTIVE";
  permissions?: string[];
  role?: "SUPER_ADMIN" | "SUB_ADMIN" | "ADMIN";
}

export interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  phone?: string;
  pargana: string;
  status: string;
  role: string;
  createdAt: string;
}

export interface AdminProfileItem {
  id: string;
  userId: string;
  name: string;
  age: number;
  gender: string;
  pargana: string;
  city: string;
  education: string;
  occupation: string;
  status: string;
  isVerified: boolean;
  isFeatured: boolean;
  photoUrl?: string;
  photos?: string[];
  verification?: {
    id: string;
    documentType: string;
    documentUrl: string;
    documentBackUrl?: string;
    status: string;
    createdAt: string;
  };
  organizationName?: string;
  designation?: string;
  businessIndustry?: string;
  businessService?: string;
  addressLine?: string;
  about?: string;
  user?: {
    email?: string;
    phone?: string;
  };
  createdAt: string;
}

export interface ParganaItem {
  id: string;
  name: string;
  gujaratiName?: string;
  code?: string;
  description?: string;
  villageCount?: string;
  computedVillageCount?: string;
  districtRegion?: string;
  leaderName?: string;
  contactPhone?: string;
  totalCount: number;
  isActive?: boolean;
}

export interface StateItem {
  id: string;
  name: string;
  gujaratiName?: string;
  code: string;
  isActive: boolean;
  _count?: { districts: number };
}

export interface DistrictItem {
  id: string;
  stateId: string;
  name: string;
  gujaratiName?: string;
  code?: string;
  isActive: boolean;
  state?: { id: string; name: string; gujaratiName?: string };
  _count?: { talukas: number };
}

export interface TalukaItem {
  id: string;
  districtId: string;
  name: string;
  gujaratiName?: string;
  code?: string;
  isActive: boolean;
  district?: { id: string; name: string; gujaratiName?: string };
  _count?: { villages: number };
}

export interface VillageItem {
  id: string;
  parganaId?: string;
  talukaId?: string;
  name: string;
  gujaratiName?: string;
  code?: string;
  pincode?: string;
  isActive: boolean;
  pargana?: { id: string; name: string; gujaratiName?: string };
  taluka?: { id: string; name: string; gujaratiName?: string };
}

export interface SiteSettings {
  siteTitle: string;
  bannerText: string;
  contactEmail: string;
  contactPhone: string;
  registrationEnabled: boolean;
  maintenanceMode: boolean;
}

export interface SamajServiceItem {
  id: string;
  title: string;
  category?: string;
  icon?: string;
  contactPhone?: string;
  contactPerson?: string;
  description?: string;
  isActive: boolean;
  createdAt?: string;
  _count?: {
    persons: number;
  };
}

export interface SamajServicePersonItem {
  id: string;
  serviceId: string;
  name: string;
  gujaratiName?: string;
  photoUrl?: string;
  phone: string;
  address?: string;
  city?: string;
  description?: string;
  experience?: string;
  profileId?: string;
  userId?: string;
  hasCandidateProfile?: boolean;
  isActive: boolean;
  createdAt?: string;
  service?: {
    id: string;
    title: string;
    category?: string;
    icon?: string;
  };
}

export interface MatchCandidate {
  id: string;
  name: string;
  pargana: string;
  district: string;
  city?: string;
  age?: number;
  gender?: string;
  photoUrl?: string | null;
  isVerified?: boolean;
  education?: string;
  occupation?: string;
  phone?: string;
  email?: string;
}

export interface AdminMatchItem {
  id: string;
  senderProfileId: string;
  receiverProfileId: string;
  candidateA: MatchCandidate;
  candidateB: MatchCandidate;
  compatibility: string;
  matchScore?: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | string;
  createdAt: string;
  matchDate: string;
  date?: string;
  userA?: any;
  userB?: any;
}

export interface AdminMatchStats {
  totalMatches: number;
  mutualInterests: number;
  acceptedProposals: number;
  pendingReview: number;
  rejectedPass: number;
}

export interface AdminMatchResponse {
  stats: AdminMatchStats;
  items: AdminMatchItem[];
}

export interface PaginatedResult<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage?: boolean;
    hasPreviousPage?: boolean;
  };
}

export interface LoginErrorMetadata extends Error {
  statusCode?: number;
  code?: string;
  lockedUntil?: string;
  remainingSeconds?: number;
  remainingAttempts?: number;
  maxAttempts?: number;
  lockoutStage?: number;
  lockoutDurationMinutes?: number;
  nextLockoutMinutes?: number;
}

export const adminApi = {
  async login(email: string, password: string): Promise<{ message: string; user: any; accessToken?: string }> {
    const res = await fetch(`${API_BASE_URL}/auth/login`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const err: LoginErrorMetadata = new Error(
        errorData.message || `HTTP error! status: ${res.status}`,
      );
      err.statusCode = res.status;
      err.code = errorData.code;
      err.lockedUntil = errorData.lockedUntil;
      err.remainingSeconds =
        typeof errorData.remainingSeconds === "number"
          ? errorData.remainingSeconds
          : undefined;
      err.remainingAttempts =
        typeof errorData.remainingAttempts === "number"
          ? errorData.remainingAttempts
          : undefined;
      err.maxAttempts =
        typeof errorData.maxAttempts === "number"
          ? errorData.maxAttempts
          : undefined;
      err.lockoutStage =
        typeof errorData.lockoutStage === "number"
          ? errorData.lockoutStage
          : undefined;
      err.lockoutDurationMinutes =
        typeof errorData.lockoutDurationMinutes === "number"
          ? errorData.lockoutDurationMinutes
          : undefined;
      err.nextLockoutMinutes =
        typeof errorData.nextLockoutMinutes === "number"
          ? errorData.nextLockoutMinutes
          : undefined;
      throw err;
    }
    return await res.json();
  },

  async logout(): Promise<{ message: string }> {
    const res = await adminFetch(`${API_BASE_URL}/auth/logout`, {
      method: "POST",
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.message || `HTTP error! status: ${res.status}`);
    }
    return await res.json();
  },

  async getDashboardStats(): Promise<DashboardStats> {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/statistics/dashboard`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },

  async getVerifications(page = 1, limit = 15, status?: string, search?: string): Promise<PaginatedResult<any>> {
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(limit));
      if (status && status !== "ALL") params.set("status", status);
      if (search && search.trim()) params.set("search", search.trim());
      const res = await adminFetch(`${API_BASE_URL}/admin/verifications?${params.toString()}`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      const json = await res.json();
      if (Array.isArray(json)) {
        return {
          data: json,
          meta: { page, limit, total: json.length, totalPages: Math.ceil(json.length / limit) || 1 }
        };
      }
      return json;
    } catch (error) { throw error; }
  },

  async updateVerificationStatus(id: string, action: string, reason?: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/verifications/${id}/verify`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify({ status: action, rejectionReason: reason }),
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.message || `HTTP error! status: ${res.status}`);
    }
    return await res.json();
  },

  async getUsers(page = 1, limit = 15, search?: string, role?: string, status?: string): Promise<PaginatedResult<AdminUserItem>> {
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(limit));
      if (search && search.trim()) params.set("search", search.trim());
      if (role && role !== "ALL") params.set("role", role);
      if (status && status !== "ALL") params.set("status", status);
      const res = await adminFetch(`${API_BASE_URL}/admin/users?${params.toString()}`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      const json = await res.json();
      if (Array.isArray(json)) {
        return {
          data: json,
          meta: { page, limit, total: json.length, totalPages: Math.ceil(json.length / limit) || 1 }
        };
      }
      return json;
    } catch (error) { throw error; }
  },

  async updateUserStatus(userId: string, status: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/users/${userId}/status`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Failed to update status");
    }
    return res.json();
  },

  async updateUserRole(userId: string, role: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/users/${userId}/role`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify({ role }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Failed to update role");
    }
    return res.json();
  },

  async deleteUser(userId: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/users/${userId}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Failed to delete user account");
    }
    return res.json();
  },

  async deleteProfile(profileId: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/profiles/${profileId}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Failed to delete matrimonial profile");
    }
    return res.json();
  },

  async getProfiles(page = 1, limit = 15, category?: string, search?: string, status?: string): Promise<PaginatedResult<AdminProfileItem>> {
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(limit));
      if (category && category !== "ALL") params.set("category", category);
      if (search && search.trim()) params.set("search", search.trim());
      if (status && status !== "ALL") params.set("status", status);
      const res = await adminFetch(`${API_BASE_URL}/admin/profiles?${params.toString()}`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      const json = await res.json();
      if (Array.isArray(json)) {
        return {
          data: json,
          meta: { page, limit, total: json.length, totalPages: Math.ceil(json.length / limit) || 1 }
        };
      }
      return json;
    } catch (error) { throw error; }
  },

  async updateProfileStatus(profileId: string, status: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/profiles/${profileId}/status`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Failed to update profile status");
    }
    return res.json();
  },

  async toggleProfileFeatured(profileId: string, isFeatured: boolean) {
    const res = await adminFetch(`${API_BASE_URL}/admin/profiles/${profileId}/feature`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify({ isFeatured }),
    });
    return res.json();
  },

  async getParganas(): Promise<ParganaItem[]> {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/parganas`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },

  async createPargana(data: Partial<ParganaItem>) {
    const res = await adminFetch(`${API_BASE_URL}/admin/parganas`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to create Pargana");
  },

  async updatePargana(id: string, data: Partial<ParganaItem>) {
    const res = await adminFetch(`${API_BASE_URL}/admin/parganas/${id}`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to update Pargana");
  },

  async deletePargana(id: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/parganas/${id}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    return checkResponse(res, "Failed to delete Pargana");
  },

  // ==================== SAMAJ SERVICES API ====================
  async getSamajServices(): Promise<SamajServiceItem[]> {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/samaj-services`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      const json = await res.json();
      return Array.isArray(json) ? json : (json?.data || []);
    } catch (error) { throw error; }
  },

  async createSamajService(data: Partial<SamajServiceItem>) {
    const res = await adminFetch(`${API_BASE_URL}/admin/samaj-services`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to create Samaj Service");
  },

  async updateSamajService(id: string, data: Partial<SamajServiceItem>) {
    const res = await adminFetch(`${API_BASE_URL}/admin/samaj-services/${id}`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to update Samaj Service");
  },

  async deleteSamajService(id: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/samaj-services/${id}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    return checkResponse(res, "Failed to delete Samaj Service");
  },

  // ==================== SAMAJ SERVICE PERSONS API ====================
  async getSamajServicePersons(
    serviceId?: string,
    page = 1,
    limit = 15,
  ): Promise<any> {
    try {
      const params = new URLSearchParams();
      if (serviceId && serviceId !== "all") params.set("serviceId", serviceId);
      params.set("page", String(page));
      params.set("limit", String(limit));
      const res = await adminFetch(
        `${API_BASE_URL}/admin/samaj-services/persons?${params.toString()}`,
        { headers: getAuthHeaders() },
      );
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      const json = await res.json();
      if (Array.isArray(json)) {
        return {
          data: json,
          meta: {
            page,
            limit,
            total: json.length,
            totalPages: Math.ceil(json.length / limit) || 1,
          },
        };
      }
      return {
        data: Array.isArray(json?.data) ? json.data : [],
        meta: json?.meta || {
          page,
          limit,
          total: (json?.data || []).length,
          totalPages: 1,
        },
      };
    } catch (error) {
      throw error;
    }
  },

  async createSamajServicePerson(data: Partial<SamajServicePersonItem>) {
    const res = await adminFetch(`${API_BASE_URL}/admin/samaj-services/persons`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to create Samaj Service Person");
  },

  async updateSamajServicePerson(id: string, data: Partial<SamajServicePersonItem>) {
    const res = await adminFetch(`${API_BASE_URL}/admin/samaj-services/persons/${id}`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to update Samaj Service Person");
  },

  async deleteSamajServicePerson(id: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/samaj-services/persons/${id}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    return checkResponse(res, "Failed to delete Samaj Service Person");
  },

  async getSettings(): Promise<SiteSettings> {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/settings`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },

  async updateSettings(settings: Partial<SiteSettings>) {
    const res = await adminFetch(`${API_BASE_URL}/admin/settings`, {
      method: "PUT",
      headers: getAuthHeaders(),
      body: JSON.stringify(settings),
    });
    return checkResponse(res, "Failed to update settings");
  },

  async getPendingPhotos() {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/photos/pending`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },
  
  async getShortlists() {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/shortlists`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },

  async getReports() {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/reports`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },

  async getMatches(params?: { status?: string; search?: string }): Promise<AdminMatchResponse> {
    try {
      const query = new URLSearchParams();
      if (params?.status && params.status !== "ALL") query.append("status", params.status);
      if (params?.search) query.append("search", params.search);
      const queryString = query.toString();
      const url = `${API_BASE_URL}/admin/matches${queryString ? `?${queryString}` : ""}`;
      const res = await adminFetch(url, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },

  async deleteMatch(id: string): Promise<any> {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/matches/${id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },

  // ==================== LOCATION HIERARCHY API ====================
  // States
  async getAdminStates(): Promise<StateItem[]> {
    try {
      const res = await adminFetch(`${API_BASE_URL}/locations/admin/states`, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },
  async createState(data: Partial<StateItem>) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/states`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to create State");
  },
  async updateState(id: string, data: Partial<StateItem>) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/states/${id}`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to update State");
  },
  async deleteState(id: string) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/states/${id}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    return checkResponse(res, "Failed to delete State");
  },

  // Districts
  async getAdminDistricts(stateId?: string): Promise<DistrictItem[]> {
    try {
      const url = stateId
        ? `${API_BASE_URL}/locations/admin/districts?stateId=${encodeURIComponent(stateId)}`
        : `${API_BASE_URL}/locations/admin/districts`;
      const res = await adminFetch(url, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },
  async createDistrict(data: Partial<DistrictItem>) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/districts`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to create District");
  },
  async updateDistrict(id: string, data: Partial<DistrictItem>) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/districts/${id}`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to update District");
  },
  async deleteDistrict(id: string) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/districts/${id}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    return checkResponse(res, "Failed to delete District");
  },

  // Talukas
  async getAdminTalukas(districtId?: string): Promise<TalukaItem[]> {
    try {
      const url = districtId
        ? `${API_BASE_URL}/locations/admin/talukas?districtId=${encodeURIComponent(districtId)}`
        : `${API_BASE_URL}/locations/admin/talukas`;
      const res = await adminFetch(url, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },
  async createTaluka(data: Partial<TalukaItem>) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/talukas`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to create Taluka");
  },
  async updateTaluka(id: string, data: Partial<TalukaItem>) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/talukas/${id}`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to update Taluka");
  },
  async deleteTaluka(id: string) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/talukas/${id}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    return checkResponse(res, "Failed to delete Taluka");
  },

  // Villages
  async getAdminVillages(params?: { parganaId?: string; talukaId?: string; search?: string }): Promise<VillageItem[]> {
    try {
      const searchParams = new URLSearchParams();
      if (params?.parganaId) searchParams.append("parganaId", params.parganaId);
      if (params?.talukaId) searchParams.append("talukaId", params.talukaId);
      if (params?.search) searchParams.append("search", params.search);

      const url = `${API_BASE_URL}/locations/admin/villages?${searchParams.toString()}`;
      const res = await adminFetch(url, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },
  async createVillage(data: Partial<VillageItem>) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/villages`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to create Village");
  },
  async updateVillage(id: string, data: Partial<VillageItem>) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/villages/${id}`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return checkResponse(res, "Failed to update Village");
  },
  async deleteVillage(id: string) {
    const res = await adminFetch(`${API_BASE_URL}/locations/admin/villages/${id}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    return checkResponse(res, "Failed to delete Village");
  },

  // ----------------------------------------------------
  // ADVERTISEMENTS (ADMIN)
  // ----------------------------------------------------
  async getAdvertisements() {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/advertisements`);
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },
  async createAdvertisement(data: any) {
    const res = await adminFetch(`${API_BASE_URL}/admin/advertisements`, {
      method: "POST",
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const msg = Array.isArray(errorData.errors) && errorData.errors.length
        ? errorData.errors.join(", ")
        : errorData.message || `Failed to create advertisement (Status: ${res.status})`;
      throw new Error(msg);
    }
    return res.json();
  },
  async updateAdvertisement(id: string, data: any) {
    const res = await adminFetch(`${API_BASE_URL}/admin/advertisements/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const msg = Array.isArray(errorData.errors) && errorData.errors.length
        ? errorData.errors.join(", ")
        : errorData.message || `Failed to update advertisement (Status: ${res.status})`;
      throw new Error(msg);
    }
    return res.json();
  },
  async deleteAdvertisement(id: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/advertisements/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.message || `Failed to delete advertisement (Status: ${res.status})`);
    }
    return res.json();
  },

  // ----------------------------------------------------
  // NOTIFICATIONS (ADMIN)
  // ----------------------------------------------------
  async getNotifications() {
    try {
      const res = await adminFetch(`${API_BASE_URL}/admin/notifications`);
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      return await res.json();
    } catch (error) { throw error; }
  },
  async createNotification(data: { title: string; message: string; target?: string; route?: string }) {
    const res = await adminFetch(`${API_BASE_URL}/admin/notifications`, {
      method: "POST",
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const msg = Array.isArray(errorData.errors) && errorData.errors.length
        ? errorData.errors.join(", ")
        : errorData.message || `Failed to create notification (Status: ${res.status})`;
      throw new Error(msg);
    }
    return res.json();
  },
  async deleteNotification(id: string) {
    const res = await adminFetch(`${API_BASE_URL}/admin/notifications/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.message || `Failed to delete notification (Status: ${res.status})`);
    }
    return res.json();
  },

  // ----------------------------------------------------
  // SUB-ADMINS & STAFF MANAGEMENT (SUPER_ADMIN ONLY)
  // ----------------------------------------------------
  async getSubAdmins(): Promise<AdminSubAdminItem[]> {
    const res = await adminFetch(`${API_BASE_URL}/admin/sub-admins`, { headers: getAuthHeaders() });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Failed to fetch sub-administrators");
    }
    return res.json();
  },

  async createSubAdmin(data: CreateSubAdminDto): Promise<AdminSubAdminItem> {
    const res = await adminFetch(`${API_BASE_URL}/admin/sub-admins`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Failed to create sub-admin account");
    }
    return res.json();
  },

  async updateSubAdmin(id: string, data: UpdateSubAdminDto): Promise<AdminSubAdminItem> {
    const res = await adminFetch(`${API_BASE_URL}/admin/sub-admins/${id}`, {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Failed to update sub-admin account");
    }
    return res.json();
  },

  async deleteSubAdmin(id: string): Promise<{ success: boolean; message: string }> {
    const res = await adminFetch(`${API_BASE_URL}/admin/sub-admins/${id}`, {
      method: "DELETE",
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Failed to delete sub-admin account");
    }
    return res.json();
  },
};
