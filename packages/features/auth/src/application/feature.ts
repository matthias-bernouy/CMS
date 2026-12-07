import { getEventAccount } from "./capabilities/accounts/get-event-account";
import { accountCreated, accountEmailVerified } from "./events/definitions";
import { getEmailConfiguration } from "./capabilities/accounts/get-email-configuration";
import { updateEmailConfiguration } from "./capabilities/accounts/update-email-configuration";
import { defineFeature } from "@bernouy/ulvia-sdk";
import { mapAccessError } from "auth/application/capabilities/mapError";
import { confirmEmailVerification } from "auth/application/capabilities/accounts/confirm-email-verification";
import { confirmPasswordReset } from "auth/application/capabilities/accounts/confirm-password-reset";
import { createPersonalAccessToken } from "auth/application/capabilities/tokens/create-personal-access-token";
import { deleteUser } from "auth/application/capabilities/users/delete-user";
import { loginPassword } from "auth/application/capabilities/sessions/login-password";
import { logout } from "auth/application/capabilities/sessions/logout";
import { requestEmailVerification } from "auth/application/capabilities/accounts/request-email-verification";
import { requestPasswordReset } from "auth/application/capabilities/accounts/request-password-reset";
import { revokePersonalAccessToken } from "auth/application/capabilities/tokens/revoke-personal-access-token";
import { setAdministrator } from "auth/application/capabilities/users/set-administrator";
import { signup } from "auth/application/capabilities/accounts/signup";
import { getUser } from "auth/application/capabilities/users/get-user";
import { inspectActor } from "auth/application/capabilities/actors/inspect-actor";
import { listPersonalAccessTokens } from "auth/application/capabilities/tokens/list-personal-access-tokens";
import { listUsers } from "auth/application/capabilities/users/list-users";
import { resolveActor } from "auth/application/capabilities/actors/resolve-actor";
export const accessFeature = defineFeature({
    contractId: "ulvia/cms.access",
    name: "CMS Access",
    description: "Authenticate actors and manage CMS membership and administrator grants.",
    version: "2.0.0",
    publisherId: "ulvia",
    catalogue: { icon: "users", categories: ["administration", "access"] },
    mapError: mapAccessError,
    documents: new URL("../../docs/", import.meta.url),
    events: [accountCreated, accountEmailVerified],
    capabilities: [
        getEventAccount,
        getEmailConfiguration,
        updateEmailConfiguration,
        confirmEmailVerification,
        confirmPasswordReset,
        createPersonalAccessToken,
        deleteUser,
        loginPassword,
        logout,
        requestEmailVerification,
        requestPasswordReset,
        revokePersonalAccessToken,
        setAdministrator,
        signup,
        getUser,
        inspectActor,
        listPersonalAccessTokens,
        listUsers,
        resolveActor,
    ],
});
export type { AccessServices } from "auth/application/interfaces/AccessServices";
export type { AccessGovernance, AccessAdministratorState } from "auth/application/interfaces/AccessGovernance";
export type { AccessUser, PublicPatMetadata } from "auth/application/core/access/projections";
