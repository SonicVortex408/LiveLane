FROM python:3.11-slim
WORKDIR /app
COPY . .
# Install from the bundled wheels (no internet needed at build time);
# fall back to PyPI with generous timeouts if the wheels folder is missing.
RUN if [ -d wheels ]; then \
      pip install --no-cache-dir --no-index --find-links=wheels -r requirements.txt; \
    else \
      pip install --no-cache-dir --default-timeout=120 --retries 10 -r requirements.txt; \
    fi
ENV PYTHONUNBUFFERED=1
CMD ["python", "-u", "main.py"]
