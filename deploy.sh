#!/usr/bin/env bash
set -euo pipefail

# === Configuration ===
APP_NAME="myocr"
INSTANCE_TYPE="t3.medium"
REGION="${AWS_REGION:-us-east-1}"
KEY_NAME="${APP_NAME}-key"
SG_NAME="${APP_NAME}-sg"
KEY_FILE="./${KEY_NAME}.pem"

echo "=== MyOCR AWS EC2 Deployment ==="
echo "Region: $REGION"
echo ""

# --- 1. Create key pair if needed ---
if [ ! -f "$KEY_FILE" ]; then
    echo "[1/5] Creating SSH key pair..."
    aws ec2 create-key-pair \
        --key-name "$KEY_NAME" \
        --query 'KeyMaterial' \
        --output text \
        --region "$REGION" > "$KEY_FILE"
    chmod 400 "$KEY_FILE"
else
    echo "[1/5] SSH key pair already exists."
fi

# --- 2. Create security group ---
echo "[2/5] Setting up security group..."
VPC_ID=$(aws ec2 describe-vpcs --filters "Name=isDefault,Values=true" \
    --query 'Vpcs[0].VpcId' --output text --region "$REGION")

SG_ID=$(aws ec2 describe-security-groups \
    --filters "Name=group-name,Values=$SG_NAME" "Name=vpc-id,Values=$VPC_ID" \
    --query 'SecurityGroups[0].GroupId' --output text --region "$REGION" 2>/dev/null || echo "None")

if [ "$SG_ID" = "None" ] || [ -z "$SG_ID" ]; then
    SG_ID=$(aws ec2 create-security-group \
        --group-name "$SG_NAME" \
        --description "MyOCR app security group" \
        --vpc-id "$VPC_ID" \
        --query 'GroupId' --output text --region "$REGION")

    # Allow SSH
    aws ec2 authorize-security-group-ingress \
        --group-id "$SG_ID" --protocol tcp --port 22 --cidr 0.0.0.0/0 --region "$REGION"
    # Allow HTTP
    aws ec2 authorize-security-group-ingress \
        --group-id "$SG_ID" --protocol tcp --port 80 --cidr 0.0.0.0/0 --region "$REGION"
    # Allow HTTPS
    aws ec2 authorize-security-group-ingress \
        --group-id "$SG_ID" --protocol tcp --port 443 --cidr 0.0.0.0/0 --region "$REGION"
fi
echo "  Security group: $SG_ID"

# --- 3. Find latest Amazon Linux 2023 AMI ---
echo "[3/5] Finding AMI..."
AMI_ID=$(aws ec2 describe-images \
    --owners amazon \
    --filters "Name=name,Values=al2023-ami-2023*-x86_64" "Name=state,Values=available" \
    --query 'Images | sort_by(@, &CreationDate) | [-1].ImageId' \
    --output text --region "$REGION")
echo "  AMI: $AMI_ID"

# --- 4. Launch EC2 instance ---
echo "[4/5] Launching EC2 instance ($INSTANCE_TYPE)..."

USER_DATA=$(cat <<'USERDATA'
#!/bin/bash
yum update -y
yum install -y docker git
systemctl enable docker
systemctl start docker

# Install Docker Compose plugin
mkdir -p /usr/local/lib/docker/cli-plugins
curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 \
    -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

# Add ec2-user to docker group
usermod -aG docker ec2-user
USERDATA
)

INSTANCE_ID=$(aws ec2 run-instances \
    --image-id "$AMI_ID" \
    --instance-type "$INSTANCE_TYPE" \
    --key-name "$KEY_NAME" \
    --security-group-ids "$SG_ID" \
    --user-data "$USER_DATA" \
    --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=$APP_NAME}]" \
    --block-device-mappings "DeviceName=/dev/xvda,Ebs={VolumeSize=30}" \
    --query 'Instances[0].InstanceId' \
    --output text --region "$REGION")

echo "  Instance: $INSTANCE_ID"
echo "  Waiting for instance to be running..."
aws ec2 wait instance-running --instance-ids "$INSTANCE_ID" --region "$REGION"

PUBLIC_IP=$(aws ec2 describe-instances \
    --instance-ids "$INSTANCE_ID" \
    --query 'Reservations[0].Instances[0].PublicIpAddress' \
    --output text --region "$REGION")

echo "  Public IP: $PUBLIC_IP"

# --- 5. Deploy the app ---
echo "[5/5] Deploying app (waiting for instance to initialize)..."
sleep 60  # Wait for user-data to finish

# Retry SSH until ready
for i in {1..10}; do
    if ssh -o StrictHostKeyChecking=no -o ConnectTimeout=10 -i "$KEY_FILE" ec2-user@"$PUBLIC_IP" "echo ready" 2>/dev/null; then
        break
    fi
    echo "  Waiting for SSH... (attempt $i/10)"
    sleep 15
done

# Copy project files
echo "  Uploading project files..."
rsync -az --exclude 'node_modules' --exclude 'venv' --exclude '__pycache__' \
    --exclude '.next' --exclude 'data' --exclude '.git' \
    -e "ssh -o StrictHostKeyChecking=no -i $KEY_FILE" \
    ./ ec2-user@"$PUBLIC_IP":~/myocr/

# Build and start on remote
echo "  Building and starting containers..."
ssh -o StrictHostKeyChecking=no -i "$KEY_FILE" ec2-user@"$PUBLIC_IP" << 'REMOTE'
cd ~/myocr
docker compose up -d --build
REMOTE

echo ""
echo "=== Deployment complete! ==="
echo ""
echo "  URL:  http://$PUBLIC_IP"
echo "  SSH:  ssh -i $KEY_FILE ec2-user@$PUBLIC_IP"
echo ""
echo "  To tear down:"
echo "    aws ec2 terminate-instances --instance-ids $INSTANCE_ID --region $REGION"
echo ""
