from django.core.management.base import BaseCommand

from store.seed import seed_customer_store


class Command(BaseCommand):
    help = 'Seed or reset the Frankie Station customer storefront database.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--no-force',
            action='store_true',
            help='Only seed if menu items do not already exist.',
        )

    def handle(self, *args, **options):
        force = not options['no_force']
        seed_customer_store(force=force)
        self.stdout.write(
            self.style.SUCCESS(
                'Frankie Station customer store database seeded successfully.'
            )
        )
