from fixtures.b.ratelimit import TokenBucket


class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


def test_burst_then_empty():
    c = Clock()
    b = TokenBucket(rate=1.0, capacity=3, clock=c)
    assert [b.allow() for _ in range(4)] == [True, True, True, False]


def test_refill_over_time():
    c = Clock()
    b = TokenBucket(rate=2.0, capacity=2, clock=c)
    b.allow()
    b.allow()
    assert b.allow() is False
    c.t = 0.5
    assert b.allow() is True


def test_capacity_cap():
    c = Clock()
    b = TokenBucket(rate=10.0, capacity=2, clock=c)
    c.t = 100.0
    assert [b.allow() for _ in range(3)] == [True, True, False]
