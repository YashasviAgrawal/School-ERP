#!/bin/sh
# CloudWatch alarms the tech plan asks for (database CPU, storage and
# connection count), plus the server's own status check, all sent to one SNS
# topic that emails (and, through its subscriptions, messages) whoever is on call.
# Run once from a machine with AWS credentials; running it again updates them.
#
#   infra/deploy/alarms.sh <rds-instance-id> <ec2-instance-id> <sns-topic-arn>
#
#   AWS_REGION       the region of the database and server (default ap-south-1)
#   DB_MAX_CONNS     alarm when connections pass this (default 150: about 80% of a
#                    db.t4g.small's limit; raise it with the instance size)
#   DB_MIN_FREE_GB   alarm when free storage falls below this (default 5)
set -eu

[ "$#" -eq 3 ] || {
  echo "usage: alarms.sh <rds-instance-id> <ec2-instance-id> <sns-topic-arn>" >&2
  exit 2
}
db="$1"
server="$2"
topic="$3"
region="${AWS_REGION:-ap-south-1}"
max_conns="${DB_MAX_CONNS:-150}"
min_free=$((${DB_MIN_FREE_GB:-5} * 1024 * 1024 * 1024))

alarm() { # name namespace metric dimension statistic operator threshold periods
  aws cloudwatch put-metric-alarm --region "$region" \
    --alarm-name "school-erp: $1" --namespace "$2" --metric-name "$3" --dimensions "$4" \
    --statistic "$5" --comparison-operator "$6" --threshold "$7" \
    --period 300 --evaluation-periods "$8" --datapoints-to-alarm "$8" --treat-missing-data breaching \
    --alarm-actions "$topic" --ok-actions "$topic"
  echo "alarm set: school-erp: $1"
}

alarm "database CPU above 80% for 15 minutes" AWS/RDS CPUUtilization "Name=DBInstanceIdentifier,Value=$db" Average GreaterThanThreshold 80 3
alarm "database storage below ${DB_MIN_FREE_GB:-5} GB" AWS/RDS FreeStorageSpace "Name=DBInstanceIdentifier,Value=$db" Minimum LessThanThreshold "$min_free" 1
alarm "database connections above $max_conns" AWS/RDS DatabaseConnections "Name=DBInstanceIdentifier,Value=$db" Maximum GreaterThanThreshold "$max_conns" 2
alarm "server status check failing" AWS/EC2 StatusCheckFailed "Name=InstanceId,Value=$server" Maximum GreaterThanThreshold 0 2
