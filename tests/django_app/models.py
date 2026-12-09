"""One row of a vector case per `Row`; a list-valued field is a related table (`<Name>Item`). Columns are named after
the vector fields; a `duration` field whose rows count in another unit than seconds has the column
`<field>_<valueUnit>`."""

from django.db import models

DECIMAL = {"max_digits": 40, "decimal_places": 20, "null": True}


class Row(models.Model):
    position = models.IntegerField()
    name = models.TextField(null=True)
    city = models.TextField(null=True)
    note = models.TextField(null=True)
    subject = models.TextField(null=True)
    tags = models.TextField(null=True)
    status = models.TextField(null=True)
    payment = models.TextField(null=True)
    level = models.TextField(null=True)
    age = models.DecimalField(**DECIMAL)
    score = models.DecimalField(**DECIMAL)
    transfers = models.DecimalField(**DECIMAL)
    born = models.DateField(null=True)
    day = models.DateField(null=True)
    at = models.DateTimeField(null=True)
    created = models.DateTimeField(null=True)
    departure = models.DateTimeField(null=True)
    arrival = models.TimeField(null=True)
    clock = models.TimeField(null=True)
    length = models.DurationField(null=True)
    walk = models.DurationField(null=True)
    walk_min = models.DecimalField(**DECIMAL)
    hours_h = models.DecimalField(**DECIMAL)

    class Meta:
        app_label = "django_app"


class TagItem(models.Model):
    row = models.ForeignKey(Row, on_delete=models.CASCADE, related_name="tag_items")
    value = models.TextField(null=True)

    class Meta:
        app_label = "django_app"


class StatusItem(models.Model):
    row = models.ForeignKey(Row, on_delete=models.CASCADE, related_name="status_items")
    value = models.TextField(null=True)

    class Meta:
        app_label = "django_app"


class AgeItem(models.Model):
    row = models.ForeignKey(Row, on_delete=models.CASCADE, related_name="age_items")
    value = models.DecimalField(**DECIMAL)

    class Meta:
        app_label = "django_app"


class BornItem(models.Model):
    row = models.ForeignKey(Row, on_delete=models.CASCADE, related_name="born_items")
    value = models.DateField(null=True)

    class Meta:
        app_label = "django_app"


MODELS = (Row, TagItem, StatusItem, AgeItem, BornItem)
"""In the order their tables are created."""

LIST_ITEMS = {"tags": "tag_items", "status": "status_items", "age": "age_items", "born": "born_items"}
"""The relation of `Row` to the items of each field whose rows may hold lists."""
