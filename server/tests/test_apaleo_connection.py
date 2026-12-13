import httpx

from server.apaleo import ApaleoClient


async def test_one_client_is_reused_for_every_call(monkeypatch):
    """Each Apaleo call must reuse the same connection pool, not open a new one."""
    monkeypatch.setenv("APALEO_CLIENT_ID", "id")
    monkeypatch.setenv("APALEO_CLIENT_SECRET", "secret")
    monkeypatch.setenv("APALEO_PROPERTY_ID", "TEST")
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.path)
        if request.url.path == "/connect/token":
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})
        return httpx.Response(200, json={"offers": [{"id": 1}]})

    client = ApaleoClient(transport=httpx.MockTransport(handler))
    first = client._client()
    assert await client.get_offers("TEST", "2099-01-01", "2099-01-02", 2) == [{"id": 1}]
    assert await client.get_offers("TEST", "2099-01-01", "2099-01-02", 2) == [{"id": 1}]
    assert client._client() is first
    # one token request, then two offer requests on the same client
    assert seen == ["/connect/token", "/booking/v1/offers", "/booking/v1/offers"]

    await client.aclose()
    assert first.is_closed
    assert client._client() is not first  # a closed client is replaced, not reused
    await client.aclose()
