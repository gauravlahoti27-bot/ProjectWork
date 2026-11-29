# CPU image. Build:  docker build -t smart-food-analyzer .
# Run:    docker run -p 8000:8000 -v sfa-data:/data -e BASIC_AUTH_USER=me -e BASIC_AUTH_PASSWORD=change-me smart-food-analyzer
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    ENVIRONMENT=production HOST=0.0.0.0 PORT=8000 \
    DATABASE_URL=sqlite:////data/smart_food.db UPLOAD_DIR=/data/uploads HF_HOME=/data/hf

WORKDIR /srv
COPY requirements.txt .
# CPU-only PyTorch keeps the image far smaller than the default CUDA build
RUN pip install torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install -r requirements.txt

COPY app ./app
COPY data/nutrition.csv ./data/nutrition.csv
COPY run.py .

RUN mkdir -p /data/uploads /data/hf && chmod -R 777 /data
VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s CMD python -c "import urllib.request,os;urllib.request.urlopen('http://127.0.0.1:%s/health'%os.environ.get('PORT','8000'))"
CMD ["python", "run.py"]
