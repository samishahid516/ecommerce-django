from rest_framework.authentication import SessionAuthentication


class NoChallengeSessionAuthentication(SessionAuthentication):
    """`SessionAuthentication` with a non-empty `authenticate_header()`.

    DRF's `APIView.handle_exception` coerces an unauthenticated request's
    `NotAuthenticated` (401) into a `403` unless the *first* authenticator in
    `DEFAULT_AUTHENTICATION_CLASSES` returns a non-None `WWW-Authenticate`
    value from `authenticate_header()`. Plain `SessionAuthentication` returns
    `None`, so every unauthenticated response on this project would otherwise
    be coerced to 403.

    Adding `BasicAuthentication` to supply that header is the wrong fix: DRF
    tries every configured authenticator against every request, so it would
    open a second, live, CSRF-bypassing credential path (`enforce_csrf` is
    only invoked by `SessionAuthentication`) on every endpoint, and its
    `WWW-Authenticate: Basic ...` header makes browsers pop up their native
    credential dialog on any 401 — including the SPA's on-load profile check.

    Returning a non-None value that isn't `Basic`/`Digest` (browsers only
    intercept those two schemes) fixes the 401/403 coercion without either
    side effect. This class authenticates exactly like `SessionAuthentication`
    — only `authenticate_header()` differs.
    """

    def authenticate_header(self, request):
        return 'Session'
