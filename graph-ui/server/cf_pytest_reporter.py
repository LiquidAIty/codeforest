# Entity: Verification Impact
# Relationship: Emits pytest outcomes for selected test cases.
import json
import os

def _emit(nodeid, status, message="", duration=0):
    file, _, name = nodeid.partition("::")
    event = dict(file=os.path.abspath(file), name=name or file, fullName=nodeid,
                 status=status, message=message[:4000], durationMs=duration * 1000)
    os.write(1, ("@@cf " + json.dumps(event) + "\n").encode())

def pytest_runtest_logstart(nodeid, location):
    _emit(nodeid, "running")

def pytest_runtest_logreport(report):
    if report.when == "call" or report.failed or report.skipped:
        _emit(report.nodeid, report.outcome, str(report.longrepr or ""), report.duration)
