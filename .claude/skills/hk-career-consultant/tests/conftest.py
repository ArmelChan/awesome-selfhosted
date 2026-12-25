def pytest_configure(config):
    config.addinivalue_line("markers", "pdf: converts a real PDF with LibreOffice")
