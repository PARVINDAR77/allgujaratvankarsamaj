import { Gender, MaritalStatus, ProfileStatus, VerificationStatus } from "../../common/enums/profile.enums";
export declare enum SortOrder {
    ASC = "asc",
    DESC = "desc"
}
export declare enum ProfileSortField {
    CREATED_AT = "createdAt",
    UPDATED_AT = "updatedAt",
    FIRST_NAME = "firstName",
    AGE = "age"
}
export declare class BaseProfileQueryDto {
    page?: number;
    limit?: number;
    gender?: Gender;
    lookingFor?: string;
    maritalStatus?: MaritalStatus;
    ageMin?: number;
    ageMax?: number;
    districtId?: string;
    district?: string;
    talukaId?: string;
    taluka?: string;
    bloodGroup?: string;
    occupationCategory?: string;
    verification?: VerificationStatus;
    status?: ProfileStatus;
    search?: string;
    keyword?: string;
    parganaId?: string;
    pargana?: string;
    city?: string;
    education?: string;
    occupation?: string;
    religion?: string;
    annualIncome?: string;
    motherTongue?: string;
    isAbroad?: any;
    pwbdCategory?: string;
    includeAllProfiles?: any;
    showInMatrimony?: any;
    ageFrom?: number;
    ageTo?: number;
    sortBy?: ProfileSortField;
    sortOrder?: SortOrder;
}
