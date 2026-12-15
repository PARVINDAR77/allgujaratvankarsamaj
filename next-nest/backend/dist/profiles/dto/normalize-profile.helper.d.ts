import { Gender, MaritalStatus } from "../../common/enums/profile.enums";
export declare function normalizeGender(val: any): Gender | undefined;
export declare function normalizeMaritalStatus(val: any): MaritalStatus | undefined;
export declare const GUJARAT_DISTRICT_ALIASES: Record<string, string[]>;
export declare function expandDistrictAliases(raw: any): string[];
