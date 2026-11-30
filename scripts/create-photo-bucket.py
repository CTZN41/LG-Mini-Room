"""Create or verify the private Seoul catalog bucket in the explicitly selected project account."""
import argparse
import boto3
from botocore.exceptions import ClientError


def create(account):
    actual = boto3.client('sts',region_name='ap-northeast-2').get_caller_identity()['Account']
    if account != actual:
        raise ValueError('The signed-in account differs from the requested project')
    region = 'ap-northeast-2'
    name = 'lg-miniroom-product-photos-' + account + '-seoul'
    s3 = boto3.client('s3',region_name=region)
    owner = dict(Bucket=name,ExpectedBucketOwner=account)
    try:
        s3.head_bucket(**owner)
    except ClientError as error:
        if error.response['ResponseMetadata']['HTTPStatusCode'] != 404:
            raise
        s3.create_bucket(Bucket=name, CreateBucketConfiguration={'LocationConstraint':region},
                         ObjectOwnership='BucketOwnerEnforced')
    if s3.get_bucket_location(**owner)['LocationConstraint'] != region:
        raise ValueError('Unexpected bucket region')
    flags = dict(BlockPublicAcls=True, IgnorePublicAcls=True, BlockPublicPolicy=True, RestrictPublicBuckets=True)
    s3.put_public_access_block(**owner,PublicAccessBlockConfiguration=flags)
    if s3.get_public_access_block(**owner)['PublicAccessBlockConfiguration'] != flags:
        raise ValueError('Bucket public access block mismatch')
    print(name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('account', help='12-digit deployment project account')
    create(parser.parse_args().account)
