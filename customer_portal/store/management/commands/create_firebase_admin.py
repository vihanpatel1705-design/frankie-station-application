from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from store.models import CustomerProfile


class Command(BaseCommand):
    help = 'Create or promote an approved Frankie Station Admin linked to a Firebase UID.'

    def add_arguments(self, parser):
        parser.add_argument('firebase_uid', type=str, help='Firebase Auth UID for the Admin user.')
        parser.add_argument('email', type=str, help='Verified email address of the Admin user.')
        parser.add_argument('--name', type=str, default='Station Admin', help='Display name for the Admin user.')

    def handle(self, *args, **options):
        uid = options['firebase_uid'].strip()
        email = options['email'].strip().lower()
        full_name = options['name'].strip() or email

        User = get_user_model()
        profile = CustomerProfile.objects.filter(firebase_uid=uid).select_related('user').first()

        if profile:
            user = profile.user
            user.email = email
            user.first_name = full_name.split(' ', 1)[0][:150]
            user.last_name = full_name.split(' ', 1)[1][:150] if ' ' in full_name else ''
            user.is_active = True
            user.is_staff = True
            user.is_superuser = True
            user.save(update_fields=['email', 'first_name', 'last_name', 'is_active', 'is_staff', 'is_superuser'])

            profile.email = email
            profile.full_name = full_name
            profile.email_verified = True
            profile.is_approved = True
            profile.save()
            action = 'Updated'
        else:
            username = f'fb_{uid}'[:150]
            user, created = User.objects.get_or_create(
                username=username,
                defaults={
                    'email': email,
                    'first_name': full_name.split(' ', 1)[0][:150],
                    'last_name': full_name.split(' ', 1)[1][:150] if ' ' in full_name else '',
                    'is_active': True,
                    'is_staff': True,
                    'is_superuser': True,
                },
            )
            if created:
                user.set_unusable_password()
                user.save(update_fields=['password'])
            else:
                user.email = email
                user.is_active = True
                user.is_staff = True
                user.is_superuser = True
                user.save(update_fields=['email', 'is_active', 'is_staff', 'is_superuser'])

            profile = CustomerProfile.objects.create(
                user=user,
                firebase_uid=uid,
                full_name=full_name,
                email=email,
                email_verified=True,
                is_approved=True,
            )
            action = 'Created'

        self.stdout.write(
            self.style.SUCCESS(
                f'{action} approved Admin "{profile.display_name}" ({profile.email}) linked to Firebase UID {uid}.'
            )
        )
