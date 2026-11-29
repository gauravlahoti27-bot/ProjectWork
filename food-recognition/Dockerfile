FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    ENVIRONMENT=production \
    HOST=0.0.0.0 \
    PORT=10000 \
    DATABASE_URL=sqlite:////data/smart_food.db \
    UPLOAD_DIR=/data/uploads \
    HF_HOME=/data/hf

WORKDIR /srv

COPY requirements.txt .

RUN pip install --no-cache-dir \
    torch==2.7.1 \
    torchvision==0.22.1 \
    --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY data/nutrition.csv ./data/nutrition.csv
COPY run.py .

RUN mkdir -p /data/uploads /data/hf && chmod -R 777 /data

VOLUME /data

EXPOSE 10000

CMD ["python", "run.py"]
